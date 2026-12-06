import { Injectable, BadRequestException } from '@nestjs/common';
import * as path from 'node:path';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { parseOffice } from 'officeparser';

import * as canvasShim from '@napi-rs/canvas';

// pdfjs-dist v6 在模块加载阶段就会访问这几个浏览器全局对象，
// Node 环境下用 @napi-rs/canvas 补齐，避免 "DOMMatrix is not defined"。
const globalScope = globalThis as unknown as Record<string, unknown>;
if (!globalScope.DOMMatrix) globalScope.DOMMatrix = canvasShim.DOMMatrix;
if (!globalScope.ImageData) globalScope.ImageData = canvasShim.ImageData;
if (!globalScope.Path2D) globalScope.Path2D = canvasShim.Path2D;
const TEXT_EXTENSIONS = new Set(['.txt', '.md']);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif']);

@Injectable()
export class AccountFileParserService {
  async parseFile(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
  ): Promise<string> {
    const ext = path
      .extname(fileName)
      .toLowerCase() as string;

    if (TEXT_EXTENSIONS.has(ext)) {
      return buffer.toString('utf-8');
    }

    if (IMAGE_EXTENSIONS.has(ext)) {
      return '';
    }

    if (ext === '.pdf') {
      const { PDFParse, VerbosityLevel } = await import('pdf-parse');
      const parser = new PDFParse({
        data: new Uint8Array(buffer),
        verbosity: VerbosityLevel.ERRORS,
      });
      try {
        const result = await parser.getText();
        return result.text ?? '';
      } finally {
        await parser.destroy();
      }
    }

    if (ext === '.docx' || ext === '.doc') {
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
      return JSON.stringify(result);
    }

    throw new BadRequestException(
      `不支持的文件格式: ${ext || fileName}`,
    );
  }
}
