"""Create disposable parser fixtures, not customer files or deliverables."""
import sys
from pathlib import Path
from docx import Document
from pptx import Presentation
from pptx.util import Inches
from openpyxl import Workbook, load_workbook

folder = Path(sys.argv[1]).resolve()
assert folder.is_dir() and folder.name.startswith('client-parser-test-')
marker = 'CLIENT_PARSER_FIXTURE_123'
text = marker + ' 客户业务资料：企业服务，预算待核实。'
doc = Document()
doc.add_heading('客户原始资料测试', level=1)
doc.add_paragraph(text)
doc.save(folder / 'fixture.docx')
assert marker in '\n'.join(p.text for p in Document(folder / 'fixture.docx').paragraphs)
ppt = Presentation()
slide = ppt.slides.add_slide(ppt.slide_layouts[6])
box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(8), Inches(2))
box.text_frame.text = text
ppt.save(folder / 'fixture.pptx')
assert marker in Presentation(folder / 'fixture.pptx').slides[0].shapes[0].text
book = Workbook()
book.active.title = '业务'
book.active.append(['客户资料', text])
book.create_sheet('约束').append(['待核实', '预算'])
book.save(folder / 'fixture.xlsx')
assert marker in load_workbook(folder / 'fixture.xlsx').active['B1'].value
(folder / 'fixture.txt').write_text(text, encoding='utf-8')
(folder / 'fixture.md').write_text('# 测试资料\n' + text, encoding='utf-8')

def pdf(output, content):
    stream = ('BT /F1 12 Tf 72 720 Td (' + content + ') Tj ET').encode('ascii') if content else b''
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'\nendstream']
    data = bytearray(b'%PDF-1.4\n')
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data.extend(str(i).encode() + b' 0 obj\n' + obj + b'\nendobj\n')
    xref = len(data)
    data.extend(b'xref\n0 6\n0000000000 65535 f \n')
    for offset in offsets[1:]:
        data.extend(f'{offset:010d} 00000 n \n'.encode())
    data.extend(b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + str(xref).encode() + b'\n%%EOF\n')
    output.write_bytes(data)
pdf(folder / 'fixture.pdf', marker)
pdf(folder / 'blank.pdf', '')
print('Temporary DOCX/PPTX/XLSX/PDF/TXT/MD fixtures created; Office content reopened and verified.')
