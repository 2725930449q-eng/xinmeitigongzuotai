// Real-format extraction checks. All documents are generated in an owned temporary directory.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const XLSX = require('xlsx');
const { FileParserService } = require('../dist/server/modules/clients/file-parser.service');
const root = path.resolve(__dirname, '..');
const fixtureDir = fs.mkdtempSync(path.join(root, 'data', 'client-parser-test-'));
(async () => {
  try {
    const python = process.env.OFFICE_TEST_PYTHON;
    assert(python, 'Set OFFICE_TEST_PYTHON to the bundled Python executable.');
    const generated = spawnSync(python, [path.join(__dirname, 'build-client-parser-fixtures.py'), fixtureDir], { stdio: 'inherit' });
    if (generated.error) throw generated.error;
    assert.equal(generated.status, 0, 'Fixture generation failed');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['CLIENT_PARSER_FIXTURE_123', '客户业务资料']]), '原始资料');
    fs.writeFileSync(path.join(fixtureDir, 'fixture.xls'), XLSX.write(book, { type: 'buffer', bookType: 'biff8' }));
    const parser = new FileParserService();
    for (const ext of ['pdf','docx','xlsx','xls','pptx','txt','md']) {
      const file = 'fixture.'+ext;
      const text = await parser.parseFile(fs.readFileSync(path.join(fixtureDir,file)),file,'application/octet-stream');
      assert.match(text, /CLIENT_PARSER_FIXTURE_123/, ext+' did not extract the known marker');
      if (ext !== 'pdf') assert.match(text, /客户业务资料/, ext+' lost Chinese text');
      assert(!text.includes('[object Object]'), ext+' must return real text');
      console.log('PASS: '+ext+' real-format text extraction');
    }
    await assert.rejects(parser.parseFile(fs.readFileSync(path.join(fixtureDir,'blank.pdf')),'blank.pdf','application/pdf'), /OCR/);
    await assert.rejects(parser.parseFile(Buffer.from('not a valid docx'),'bad.docx','application/octet-stream'));
    await assert.rejects(parser.parseFile(Buffer.from('old document'),'legacy.doc','application/msword'), /docx/);
    await assert.rejects(parser.parseFile(Buffer.from('image'),'scan.png','image/png'), /OCR/);
    await assert.rejects(parser.parseFile(Buffer.alloc(25*1024*1024+1),'large.txt','text/plain'), /25MB/);
    console.log('PASS: blank PDF/OCR, corrupt DOCX, legacy DOC, image and oversized input rejected. No API calls, real customer files or database writes.');
  } finally {
    assert(path.dirname(fixtureDir) === path.join(root,'data') && path.basename(fixtureDir).startsWith('client-parser-test-'));
    fs.rmSync(fixtureDir,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
