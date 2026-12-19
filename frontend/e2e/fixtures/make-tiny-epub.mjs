/**
 * @file make-tiny-epub.mjs
 * @description Writes e2e/fixtures/tiny.epub: a small valid EPUB 3 of ten chapters with several pages each, so the reader paginates and the regression specs (column choice, narrow fallback, page turns) have somewhere to turn. The text is generated from a fixed word list, so the file is byte-for-byte the same every run. Zip written by hand (stored, no compression) to avoid a dependency.
 * Run: node e2e/fixtures/make-tiny-epub.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const CHAPTERS = ['The Yard', 'Sparks', 'What the River Took', 'Iron Weather', 'Night Shift', 'The Loan', 'Dead Reckoning', 'A House on Stilts', 'The Long Quiet', 'Last Trams'];
const WORDS = (
  'the engine never stopped it only grew quieter way a house does after midnight Ada liked hour tram yard lights came one by gauges watched her ' +
  'she walked length of shed with hand on cold rail counting rivets out habit until reached boiler door and warm square light behind river ' +
  'dog barking somewhere beyond fence somebody had left two cups on crate set as though he known empty trams are fast later would remember ' +
  'this was last quiet night salt signal tidewater ledger stove steam coal rain wind bridge lamp window kettle ticket platform'
).split(' ');

let seed = 7;
const next = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed;
};

function sentence() {
  const n = 8 + (next() % 9);
  const words = Array.from({ length: n }, () => WORDS[next() % WORDS.length]);
  words[0] = words[0][0].toUpperCase() + words[0].slice(1);
  return `${words.join(' ')}.`;
}

function paragraph() {
  const n = 3 + (next() % 3);
  return `<p>${Array.from({ length: n }, sentence).join(' ')}</p>`;
}

const chapterXhtml = (title, index) => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><meta charset="utf-8"/><title>${title}</title></head>
<body>
<h1>${index + 1}. ${title}</h1>
${Array.from({ length: 40 }, paragraph).join('\n')}
</body>
</html>
`;

const files = [];
const add = (name, content) => files.push({ name, data: Buffer.from(content, 'utf8') });

add('mimetype', 'application/epub+zip');
add(
  'META-INF/container.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`,
);
add(
  'OEBPS/content.opf',
  `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:5a1b0c2e-7d34-4a53-9b8e-0f1c2d3e4f50</dc:identifier>
    <dc:title>The Quiet Engine</dc:title>
    <dc:creator>Mila Venn</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${CHAPTERS.map((_, i) => `    <item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('\n')}
  </manifest>
  <spine>
${CHAPTERS.map((_, i) => `    <itemref idref="c${i + 1}"/>`).join('\n')}
  </spine>
</package>
`,
);
add(
  'OEBPS/nav.xhtml',
  `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><meta charset="utf-8"/><title>Contents</title></head>
<body>
<nav epub:type="toc" id="toc"><h1>Contents</h1>
<ol>
${CHAPTERS.map((title, i) => `  <li><a href="c${i + 1}.xhtml">${title}</a></li>`).join('\n')}
</ol></nav>
</body>
</html>
`,
);
CHAPTERS.forEach((title, i) => add(`OEBPS/c${i + 1}.xhtml`, chapterXhtml(title, i)));

// ---- a stored zip ----
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
const parts = [];
const central = [];
let offset = 0;
for (const { name, data } of files) {
  const nameBuf = Buffer.from(name, 'utf8');
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  parts.push(local, nameBuf, data);

  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(20, 4);
  entry.writeUInt16LE(20, 6);
  entry.writeUInt16LE(0, 8);
  entry.writeUInt16LE(0, 10);
  entry.writeUInt16LE(DOS_TIME, 12);
  entry.writeUInt16LE(DOS_DATE, 14);
  entry.writeUInt32LE(crc, 16);
  entry.writeUInt32LE(data.length, 20);
  entry.writeUInt32LE(data.length, 24);
  entry.writeUInt16LE(nameBuf.length, 28);
  entry.writeUInt32LE(offset, 42);
  central.push(entry, nameBuf);
  offset += local.length + nameBuf.length + data.length;
}
const centralBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);

const out = join(here, 'tiny.epub');
writeFileSync(out, Buffer.concat([...parts, centralBuf, end]));
console.log(`wrote ${out}`);
