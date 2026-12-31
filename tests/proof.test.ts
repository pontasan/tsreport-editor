import { it, expect } from 'vitest'
import { fitInk, issueText, addProofEvent, proofMark, relocateInk, isOutstanding, type Proof, type Mark } from '@/lib/common/report/proof'
import { ConsistencyException } from '@/lib/common/exception/consistency_exception'

const page = { width: 200, height: 300, targets: [{id:'one',x:10,y:10,width:50,height:50}] }
function sample(): Proof {
    return { versions: [
        { id:'a', pages:[page], author:'owner', at:'today' },
        { id:'b', pages:[{...page,targets:[]},{...page,targets:[{...page.targets[0]!,x:50}]}], author:'owner', at:'later' },
    ], threads:[] }
}
const mark: Mark = { version:'a',page:0,point:[11,12],target:'one',strokes:[[[11,12],[15,18]]] }
it('keeps the original ink, moves a unique placement and refuses ambiguous matches',()=>{
    const proof=sample()
    addProofEvent(proof,{version:'a',mark,text:'fix price'},'a','author','1')
    const t=proof.threads[0]!
    const v=proof.versions[1]!
    expect(proofMark(t,proof.versions,v)).toMatchObject({page:1,point:[51,12],strokes:[[[51,12],[55,18]]]})
    v.pages.push(page)
    expect(proofMark(t,proof.versions,v)).toBeUndefined()
    expect(proofMark(t,proof.versions,proof.versions[0]!)).toEqual(mark)
})
it('retains concurrent replies but rejects stale changes and requires a correction before closing',()=>{
    const proof=sample()
    addProofEvent(proof,{version:'a',mark:{version:'a',page:0,strokes:[]},text:'question'},'a','author','1')
    const update={thread:0,version:'b',expected:1,text:'response'}
    expect(()=>addProofEvent(proof,{...update,status:'closed'},'b','editor','2')).toThrow()
    addProofEvent(proof,update,'b','editor','2')
    addProofEvent(proof,update,'c','other','3')
    expect(()=>addProofEvent(proof,{...update,status:'fixed'},'b','editor','4')).toThrow(ConsistencyException)
    addProofEvent(proof,{...update,status:'fixed',expected:3},'b','editor','4')
    addProofEvent(proof,{...update,status:'returned',expected:4},'a','author','5')
    expect(proof.threads[0]!.events.map(e=>isOutstanding(e.status))).toEqual([true,true,true,false,true])
})
it('rejects empty or off-page marks and accepts handwriting alone',()=>{
    const proof=sample()
    for(const bad of [{...mark,point:[-1,0] as [number,number]},{...mark,strokes:[]}]){
        expect(()=>addProofEvent(proof,{version:'a',mark:bad,text:''},'a','author','1')).toThrow()
    }
    addProofEvent(proof,{version:'a',mark,text:''},'a','author','1')
    expect(proof.threads).toHaveLength(1)
})

it('requires a new correction, reporter verification and a reason on each return',()=>{
    const proof=sample()
    const post=(user:string,version:string,status:'fixed'|'returned'|'closed'|'working',text='change') =>
        addProofEvent(proof,{version,status,text,thread:0,expected:proof.threads[0]!.events.length},user,user,'time')
    addProofEvent(proof,{version:'a',mark,text:'question'},'a','author','1')
    expect(()=>post('b','a','fixed')).toThrow()
    expect(()=>post('b','b','fixed',' ')).toThrow()
    post('b','b','fixed')
    addProofEvent(proof,{thread:0,version:'a',text:'see original'},'b','editor','3')
    expect(()=>post('b','b','closed')).toThrow()
    expect(()=>post('a','a','closed')).toThrow()
    expect(()=>post('a','b','returned',' ')).toThrow()
    expect(()=>post('b','b','working')).toThrow()
    post('a','b','returned','still wrong')
    post('b','b','working')
    expect(()=>post('b','b','fixed')).toThrow()
    proof.versions.push({...proof.versions[1]!,id:'c'})
    post('b','c','fixed')
    expect(()=>post('a','b','closed')).toThrow()
    post('a','c','closed')
    expect(proof.threads[0]!.events.at(-1)).toMatchObject({version:'c',user:'a',status:'closed'})
    expect(relocateInk(mark,[199,299],page)).toEqual([[[199,299],[200,300]]])
})

it('edits the author’s note without changing the first event or treating replies as edits',()=>{
    const proof=sample()
    addProofEvent(proof,{version:'a',mark,text:'initial'},'author','Author','1')
    const edit={version:'a',thread:0,expected:1,reviseText:true as const,text:'revised'}
    expect(()=>addProofEvent(proof,edit,'other','Other','2')).toThrow()
    expect(()=>addProofEvent(proof,{...edit,text:' '},'author','Author','2')).toThrow()
    addProofEvent(proof,edit,'author','Author','2')
    expect(()=>addProofEvent(proof,{...edit,text:'stale'},'author','Author','3')).toThrow(ConsistencyException)
    addProofEvent(proof,{version:'a',thread:0,text:'reply'},'other','Other','4')
    const thread=proof.threads[0]!
    expect(issueText(thread)).toBe('revised')
    expect(thread.events.map(e=>e.text)).toEqual(['initial','revised','reply'])
    expect(proofMark(thread,proof.versions,proof.versions[0]!)).toEqual(mark)
})

it('validates mask order, brush bounds and projection into a resized placement', () => {
    const proof = sample()
    const change = { version:'a', mark:{ ...mark, cuts:[{ after:1, path:[[12,12]] as [number,number][], radius:4 }] }, text:'' }
    for (const invalid of [{after:0},{after:2},{radius:0},{radius:Infinity},{path:[]},{path:[[201,12]]}]) {
        const cut = { ...change.mark.cuts[0]!, ...invalid }
        expect(()=>addProofEvent(proof,{...change,mark:{...mark,cuts:[cut]}} as typeof change,'a','A','1')).toThrow()
    }
    addProofEvent(proof,change,'a','A','1')
    const version=proof.versions[1]!
    version.pages[1]!.targets[0]!.width=100
    version.pages[1]!.targets[0]!.height=100
    expect(proofMark(proof.threads[0]!,proof.versions,version)?.cuts).toEqual([{after:1,path:[[54,14]],radius:8}])
})

it('keeps pin, stroke and erased pixels together even when dragged against the edge', () => {
    const original: Mark = { ...mark, cuts:[{ after:1, path:[[13,12],[14,19]], radius:2 }] }
    const edge = fitInk(original,[200,300],page)
    expect(edge.point).toEqual([196,293])
    expect(edge.strokes).toEqual([[[196,293],[200,299]]])
    expect(edge.cuts![0]!.path).toEqual([[198,293],[199,300]])
    expect(fitInk(edge,original.point!,page)).toEqual(original)
})
it('keeps the projected mask and strokes within a smaller revision for erase and undo', () => {
    const proof=sample()
    const original: Mark = { ...mark, strokes:[[[11,12],[198,290]]], cuts:[{after:1,path:[[15,16],[199,295]],radius:2}] }
    addProofEvent(proof,{version:'a',mark:original,text:'fix'},'a','A','1')
    const version=proof.versions[1]!
    version.pages[1]!.width=100
    version.pages[1]!.height=80
    const result=proofMark(proof.threads[0]!,proof.versions,version)!
    expect(result.cuts![0]!.radius).toBeLessThan(2)
    expect(result.target).toBeUndefined()
    addProofEvent(proof,{version:'b',thread:0,expected:1,mark:result,text:''},'a','A','2')
    expect(proof.threads[0]!.events[0]!.mark).toEqual(original)
})
