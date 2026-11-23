const PDF_MAGIC = '%PDF-';
const ZIP_MAGIC = 'PK\u0003\u0004';
const PPTX_ENTRIES = ['[Content_Types].xml', 'ppt/presentation.xml'];

function sniffSlideType(bytes) {
  if (!bytes || bytes.length < 8) return null;
  const head = bytes.subarray(0, 5).toString('latin1');
  if (head === PDF_MAGIC) return 'pdf';
  if (head.slice(0, 4) === ZIP_MAGIC && PPTX_ENTRIES.every((name) => bytes.includes(name))) return 'pptx';
  return null;
}

module.exports = { sniffSlideType };
