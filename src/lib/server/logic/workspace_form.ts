import { BusinessException } from '@/lib/common/exception/business_exception'
import { MAX_UPLOAD_BYTES } from '@/lib/common/workspace_limits'

// Allow room for multipart headers, boundaries and the workspace path.
const requestLimit = MAX_UPLOAD_BYTES + 64 * 1024

export function readWorkspaceForm(request: Request) {
    if (!request.body || Number(request.headers.get('content-length')) > requestLimit) {
        throw new BusinessException('アップロードの受信サイズが不正です。')
    }
    let received = 0
    const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            received += chunk.byteLength
            if (received > requestLimit) throw new BusinessException('ファイルサイズが大きすぎます')
            controller.enqueue(chunk)
        },
    }))
    return new Response(body, { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData()
}
