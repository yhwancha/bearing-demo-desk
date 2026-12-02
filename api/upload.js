// 첨부 자료 올리기 (브라우저 → Vercel Blob 직접 업로드용 토큰 발급)
import { handleUpload } from '@vercel/blob/client';
import { isAuthed } from '../lib/auth.js';
import { readBody } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const body = readBody(req);
  // 업로드 완료 알림(blob.upload-completed)은 Vercel 이 보내므로 로그인 쿠키가 없습니다. 토큰 발급만 잠급니다.
  if (body?.type === 'blob.generate-client-token' && !isAuthed(req)) return res.status(401).json({ error: '로그인이 필요해요' });
  try {
    const out = await handleUpload({
      request: req,
      body,
      // html/ 로 시작하면 HTML 올리기의 큰 파일(배포 후 지움), 아니면 AI 데모 첨부 자료
      onBeforeGenerateToken: async (pathname) => ({
        allowedContentTypes: pathname.startsWith('html/')
          ? ['text/html']
          : ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'],
        maximumSizeInBytes: 30 * 1024 * 1024,
        addRandomSuffix: true,
      }),
      onUploadCompleted: async () => {},
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}
