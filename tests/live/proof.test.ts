import sharp from 'sharp'
import { expect, it } from 'vitest'
import { LIVE_EDITOR_BASE as base } from './live_environment'

async function headers(userId: string) {
    const token = crypto.randomUUID()
    const auth = { 'Content-Type': 'application/json', cookie: 'csrf_token=' + token, 'X-TemplateV3-Csrf-Token': token }
    const result = await fetch(base + '/api/auth/login', {
        method: 'POST', headers: auth, body: JSON.stringify({ userId, pass: 'pass' }),
    })
    expect(result.status).toBe(200)
    const session = /token=([^;]+)/.exec(result.headers.get('set-cookie')!)![1]
    return { ...auth, cookie: auth.cookie + '; token=' + session }
}

it('limits unpublished proof access to authorised readers and prevents invalid publication',async()=>{
    const owner=await headers('test')
    const other=await headers('admin')
    const { user }=await (await fetch(base+'/api/users/me',{headers:owner})).json()
    const url=base+'/api/proofs?workspace='+user.workspaceKey+'&folder=&name=review-access'
    expect((await fetch(url,{headers:owner})).status).toBe(200)
    expect((await fetch(url,{headers:other})).status).toBe(403)
    expect((await fetch(url,{headers:other,method:'POST',body:'{}'})).status).toBe(403)
    expect((await fetch(url,{headers:owner,method:'POST',body:JSON.stringify({action:'publish',previous:null,pages:[]})})).status).toBe(400)
})

it('records a shared correction, replies and reporter verification across two accounts',async()=>{
    const owner=await headers('test')
    const editor=await headers('admin')
    async function key(headers:typeof owner) {
        return (await (await fetch(base+'/api/users/me',{headers})).json()).user.workspaceKey
    }
    const workspace=await key(owner)
    const path='review-'+crypto.randomUUID()
    const folder=base+'/api/workspace/'+workspace
    const url=base+'/api/proofs?workspace='+workspace+'&folder='+path+'&name=review'
    const post=(headers:typeof owner,value:unknown,endpoint=url)=>fetch(endpoint,{method:'POST',headers,body:JSON.stringify(value)})
    async function publish(headers:typeof owner,previous:string|null){
        const upload=crypto.randomUUID()
        const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
        expect((await fetch(url+'&upload='+upload+'&page=0',{method:'PUT',headers,body:png})).ok).toBe(true)
        const result=await post(headers,{action:'publish',upload,previous,pages:[{width:1,height:1,targets:[]}]})
        expect(result.status).toBe(200)
        return (await result.json()).versions.at(-1).id
    }
    expect((await post(owner,{path},folder+'/dirs')).ok).toBe(true)
    try {
        const share=await post(owner,{path,granteeWorkspaceKey:await key(editor),canRead:true,canWrite:true},base+'/api/folder-shares')
        expect((await share.json()).ok).toBe(true)
        const version=await publish(owner,null)
        const event=(headers:typeof owner,update:object)=>post(headers,{action:'post',update})
        expect((await event(owner,{version,mark:{version,page:0,strokes:[]},text:'fix'})).ok).toBe(true)
        const replies=await Promise.all(Array.from({length:8},(_,i)=>i%2?owner:editor).map((headers,i)=>event(headers,{version,thread:0,text:'reply'+i})))
        expect(replies.every(r=>r.ok)).toBe(true)
        const current=await (await fetch(url,{headers:owner})).json()
        expect(current.threads[0].events.map((e:{text:string})=>e.text).sort()).toEqual(['fix','reply0','reply1','reply2','reply3','reply4','reply5','reply6','reply7'])
        const next=await publish(editor,version)
        const fixed={version:next,thread:0,status:'fixed',text:'changed',expected:9}
        expect((await event(editor,{...fixed,version})).status).toBe(400)
        expect((await event(editor,fixed)).ok).toBe(true)
        expect((await event(owner,fixed)).ok).toBe(false)
        const verify={...fixed,status:'closed',expected:10}
        expect((await event(editor,verify)).status).toBe(400)
        const reject={...verify,status:'returned'}
        expect((await event(owner,{...reject,text:''})).status).toBe(400)
        expect((await event(owner,reject)).ok).toBe(true)
        expect((await event(editor,{...fixed,expected:11})).status).toBe(400)
        const final=await publish(editor,next)
        expect((await event(editor,{...fixed,version:final,expected:11})).ok).toBe(true)
        expect((await event(owner,{...verify,expected:12})).status).toBe(400)
        expect((await event(owner,{...verify,version:final,expected:12})).ok).toBe(true)
        const saved=await (await fetch(url,{headers:editor})).json()
        expect(saved.threads[0].events).toHaveLength(13)
        expect(saved.threads[0].events[12]).toMatchObject({status:'closed',version:final})
    } finally {
        expect((await fetch(folder+'/files/'+path,{method:'DELETE',headers:owner})).ok).toBe(true)
    }
})

it('uploads and discards a proof PNG larger than the default proxy limit', async () => {
    const owner = await headers('test')
    const { user } = await (await fetch(base + '/api/users/me', { headers: owner })).json()
    const upload = crypto.randomUUID()
    const url = base + '/api/proofs?workspace=' + user.workspaceKey + '&folder=&name=proxy-limit'
    const png = await sharp({ create: { width: 1200, height: 1200, channels: 3, background: '#527392' } })
        .png({ compressionLevel: 0 }).toBuffer()
    expect(png.byteLength).toBeGreaterThan(3 * 1024 * 1024)
    const result = await fetch(url + '&page=0&upload=' + upload, {
        method: 'PUT', headers: { ...owner, 'Content-Type': 'image/png' }, body: new Uint8Array(png),
    })
    expect(result.status).toBe(200)
    const discarded = await fetch(url, {
        method: 'POST', headers: owner, body: JSON.stringify({ action: 'discard', upload }),
    })
    expect(discarded.status).toBe(200)
})

it('commits the first issue together with its sheet and keeps placement reviews separate',async()=>{
    const owner=await headers('test')
    const { user }=await (await fetch(base+'/api/users/me',{headers:owner})).json()
    const url=base+'/api/proofs?workspace='+user.workspaceKey+'&folder=&name='+crypto.randomUUID()
    const placement=url+'&scope=placement'
    const upload=crypto.randomUUID()
    const png=await sharp({create:{width:2,height:2,channels:3,background:'white'}}).png().toBuffer()
    const headersPng={...owner,'Content-Type':'image/png'}
    expect((await fetch(placement+'&page=0&upload='+upload,{method:'PUT',headers:headersPng,body:new Uint8Array(png)})).status).toBe(200)
    const post=(x:number)=>fetch(placement,{method:'POST',headers:owner,body:JSON.stringify({
        action:'publish',upload,previous:null,pages:[{width:2,height:2,targets:[]}],
        initial:{text:'first',mark:{page:0,point:[x,1],strokes:[[[1,1]]]}}
    })})
    expect((await post(3)).status).toBe(400)
    expect((await (await fetch(placement,{headers:owner})).json()).versions).toEqual([])
    const result=await post(1)
    expect(result.status).toBe(200)
    const saved=await result.json()
    const version=saved.versions[0].id
    expect(saved.threads[0].events[0]).toMatchObject({text:'first',version,mark:{version,page:0}})
    expect((await (await fetch(url,{headers:owner})).json()).threads).toEqual([])
})
