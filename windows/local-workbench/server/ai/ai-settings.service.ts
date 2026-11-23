import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Settings = { baseUrl: string; model: string; apiKey: string };
@Injectable()
export class AiSettingsService {
  private readonly file = join(process.cwd(), 'data', 'ai-settings.json');
  private readonly stored: Partial<Settings> = this.read();

  private read(): Partial<Settings> {
    if (!existsSync(this.file)) return {};
    try { return JSON.parse(readFileSync(this.file, 'utf8')); }
    catch { throw new Error('本机 AI 配置无法读取，请检查 data/ai-settings.json。'); }
  }
  current(): Settings {
    return {
      baseUrl: this.stored.baseUrl || process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
      model: this.stored.model || process.env.DEEPSEEK_MODEL || 'deepseek-chat',
      apiKey: this.stored.apiKey ?? process.env.DEEPSEEK_API_KEY ?? '',
    };
  }
  status() {
    const c = this.current();
    return { baseUrl: c.baseUrl, model: c.model, hasApiKey: Boolean(c.apiKey), keyHint: c.apiKey ? '已保存（不显示密钥）' : '未配置' };
  }
  resolve(input: unknown): Settings {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('配置格式不正确');
    const body = input as Record<string, unknown>;
    for (const key of ['baseUrl', 'model', 'apiKey']) {
      if (body[key] !== undefined && typeof body[key] !== 'string') throw new BadRequestException(`${key} 必须为文字`);
    }
    const current = this.current();
    let baseUrl = String(body.baseUrl ?? current.baseUrl).trim().replace(/\/+$/, '');
    let url: URL;
    try { url = new URL(baseUrl); } catch { throw new BadRequestException('请输入正确的 API 地址'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new BadRequestException('API 地址必须使用 HTTPS，且不能带密钥、查询参数或片段');
    }
    if (url.pathname.endsWith('/chat/completions')) throw new BadRequestException('请填写基础地址，不要包含 /chat/completions');
    baseUrl = url.toString().replace(/\/+$/, '');
    const model = String(body.model ?? current.model).trim();
    const newKey = String(body.apiKey ?? '').trim();
    if (!model || model.length > 150 || /[\r\n]/.test(model)) throw new BadRequestException('请填写有效的模型名称');
    if (newKey.length > 4096 || /[\r\n]/.test(newKey)) throw new BadRequestException('密钥格式不正确');
    if (new URL(current.baseUrl).origin !== url.origin && current.apiKey && !newKey) {
      throw new BadRequestException('更换服务商地址时，请重新填写该服务商的密钥，避免误发旧密钥');
    }
    return { baseUrl, model, apiKey: newKey || current.apiKey };
  }
  save(input: unknown) {
    const settings = this.resolve(input);
    if (!settings.apiKey) throw new BadRequestException('请先填写 API Key');
    try {
      mkdirSync(join(process.cwd(), 'data'), { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(settings, null, 2), { encoding: 'utf8', mode: 0o600 });
      renameSync(this.file + '.tmp', this.file);
    } catch { throw new ServiceUnavailableException('无法保存本机 AI 配置，请检查本地目录权限'); }
    Object.assign(this.stored, settings);
    return this.status();
  }
  async test(input: unknown) {
    const settings = this.resolve(input);
    if (!settings.apiKey) throw new BadRequestException('请填写 API Key，或先保存密钥');
    const start = Date.now();
    try {
      const response = await fetch(`${settings.baseUrl}/chat/completions`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { Authorization: `Bearer ${settings.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: settings.model, messages: [{ role: 'user', content: '请只回复：连接成功' }], max_tokens: 32, stream: false }),
      });
      // 不透传上游响应/错误体，避免服务商回显密钥或请求内容。
      if (!response.ok) {
        const messages: Record<number, string> = { 401: '密钥无效或未授权', 402: '账户余额不足', 403: '服务商拒绝访问，请检查权限', 404: 'API 地址或模型不存在', 429: '请求过于频繁或额度受限' };
        return { ok: false, message: messages[response.status] || `服务商返回错误（HTTP ${response.status}）` };
      }
      const payload = await response.json() as { choices?: { message?: { content?: string } }[] };
      if (!payload.choices?.[0]?.message?.content) return { ok: false, message: '接口可访问，但没有收到有效的文字回复，请核对模型' };
      return { ok: true, message: '文字模型连接成功', elapsedMs: Date.now() - start };
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      return { ok: false, message: ['AbortError', 'TimeoutError'].includes(name) ? '连接超时，请检查网络或稍后重试' : '无法完成连接，请检查网络、API 地址和 HTTPS 证书' };
    }
  }
}
