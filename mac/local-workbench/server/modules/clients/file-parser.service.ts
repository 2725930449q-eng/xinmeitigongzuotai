import { Injectable, BadRequestException } from '@nestjs/common';
import * as path from 'node:path';
import { PDFParse, VerbosityLevel } from 'pdf-parse';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { parseOffice } from 'officeparser';

const TEXT_EXTENSIONS = new Set(['.txt', '.md']);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif']);

@Injectable()
export class FileParserService {
  async parseFile(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
  ): Promise<string> {
    const ext = path
      .extname(fileName)
      .toLowerCase() as string;

    if (buffer.length > 25 * 1024 * 1024) throw new BadRequestException('文件超过25MB限制');
    if (TEXT_EXTENSIONS.has(ext)) {
      return buffer.toString('utf-8');
    }

    if (ext === '.doc') throw new BadRequestException('不支持旧版.doc，请转换为.docx后上传');
    if (IMAGE_EXTENSIONS.has(ext)) {
      throw new BadRequestException('图片需先OCR转换为文字，当前接口不提供OCR');
    }

    if (ext === '.pdf') {
      const parser = new PDFParse({
        data: new Uint8Array(buffer),
        verbosity: VerbosityLevel.ERRORS,
      });
      try {
        const result = await parser.getText();
        const text = (result.pages ?? []).map(page => page.text).join('\n');
        if (!text.trim()) throw new BadRequestException('PDF未提取到文字，可能为扫描PDF，请先OCR或转换为含文字的文件');
        return text;
      } finally {
        await parser.destroy();
      }
    }

    if (ext === '.docx') {
      const result = await mammoth.extractRawText({ buffer });
      return result.value ?? '';
    }

    if (ext === '.xlsx' || ext === '.xls') {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const sheetNames = workbook.SheetNames;
      const parts: string[] = [];
      for (const name of sheetNames) {
        const sheet = workbook.Sheets[name];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        if (csv.trim()) {
          parts.push(`=== Sheet: ${name} ===\n${csv}`);
        }
      }
      return parts.join('\n\n');
    }

    if (ext === '.pptx') {
      const result = await parseOffice(buffer);
      if (typeof result === 'string') return result;
      // officeparser v8 返回 { value, ... }，不能 String(object) 冒充已提取正文。
      const converted = await result.to('text');
      if (typeof converted.value !== 'string' || !converted.value.trim()) {
        throw new BadRequestException('PPTX未提取到文字，请提供含文字的幻灯片；图片内容需先OCR');
      }
      return converted.value;
    }

    throw new BadRequestException(
      `不支持的文件格式: ${ext || fileName}`,
    );
  }
}
