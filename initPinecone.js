// Tạo Pinecone serverless index (dense, cosine) khớp với số chiều embedding. Chạy: npm run pinecone:init
import 'dotenv/config';
import { getPinecone, EMBEDDING_DIMENSION } from '../vectorDb.js';

const name = process.env.PINECONE_INDEX;
if (!process.env.PINECONE_API_KEY || !name) {
  console.error('Thiếu PINECONE_API_KEY hoặc PINECONE_INDEX trong backend/.env');
  process.exit(1);
}

const pc = getPinecone();
try {
  console.log(`Đang tạo index "${name}" (${EMBEDDING_DIMENSION} chiều, cosine)...`);
  await pc.createIndex({
    name,
    dimension: EMBEDDING_DIMENSION,
    metric: 'cosine',
    spec: {
      serverless: {
        cloud: process.env.PINECONE_CLOUD || 'aws',
        region: process.env.PINECONE_REGION || 'us-east-1',
      },
    },
    suppressConflicts: true,
    waitUntilReady: true,
  });
  const info = await pc.describeIndex(name);
  if (info.dimension && info.dimension !== EMBEDDING_DIMENSION) {
    console.error(`✖ Index "${name}" đã tồn tại với ${info.dimension} chiều, không khớp EMBEDDING_DIMENSION=${EMBEDDING_DIMENSION}. Hãy đổi PINECONE_INDEX hoặc xoá index cũ.`);
    process.exit(1);
  }
  console.log(`✔ Index "${name}" đã sẵn sàng.`);
} catch (err) {
  console.error('✖ Tạo index thất bại:', err.message);
  process.exit(1);
}
