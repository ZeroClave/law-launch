(() => {
  'use strict';

  const MiB = 1024 * 1024;
  const maxXmlBytes = 16 * MiB;
  const maxPages = 300;
  const fallback = '请改为粘贴文本。';
  class ImportError extends Error {}

  function checkLength(text, maxChars, pendingSeparator = 0) {
    if (text.length > maxChars + pendingSeparator) {
      throw new ImportError(`提取文字超过 ${maxChars.toLocaleString('zh-CN')} 字，请分段粘贴。`);
    }
  }

  // Only inflate the main document, never media, embedded objects or linked content.
  async function readMainXml(bytes) {
    const zip = await JSZip.loadAsync(bytes);
    const entry = zip.file('word/document.xml');
    if (!entry) throw new ImportError('未找到 Word 正文，' + fallback);
    const tooBig = () => new ImportError('Word 正文结构超过 16 MB，请拆分文档或粘贴文本。');
    if (entry._data.uncompressedSize > maxXmlBytes) throw tooBig();
    const stream = entry.internalStream('uint8array');
    const chunks = [];
    let size = 0;
    await new Promise((resolve, reject) => {
      stream.on('data', chunk => {
        size += chunk.byteLength;
        if (size > maxXmlBytes) {
          stream.pause();
          reject(tooBig());
          return;
        }
        chunks.push(chunk);
      }).on('error', reject).on('end', resolve).resume();
    });
    const data = new Uint8Array(await new Blob(chunks).arrayBuffer());
    const encoding = data[0] === 0xff ? 'utf-16le' : data[0] === 0xfe ? 'utf-16be' : 'utf-8';
    return new TextDecoder(encoding, {fatal: true}).decode(data);
  }

  async function readWord(bytes, maxChars) {
    const xml = await readMainXml(bytes);
    if (xml.includes('<!DOCTYPE')) throw new ImportError('无法读取此 Word 文档，' + fallback);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const ns = doc.documentElement.namespaceURI;
    const body = doc.getElementsByTagNameNS(ns, 'body')[0];
    if (!body || doc.getElementsByTagName('parsererror').length) {
      throw new ImportError('Word 正文格式异常，' + fallback);
    }

    let text = '';
    function walk(node) {
      const tag = node.namespaceURI === ns ? node.localName : '';
      // Paragraph properties may contain tab-stop definitions, not text tabs.
      if (tag === 'pPr' || tag === 'rPr' || tag === 'del' || tag === 'moveFrom' || node.localName === 'Fallback') return;
      if (tag === 't') text += node.textContent;
      else if (tag === 'br' || tag === 'cr') text += '\n';
      else if (tag === 'tab') text += '\t';
      else {
        for (const child of node.children) walk(child);
        if (tag === 'p') text += '\n';
        if (tag === 'tc') text = text.replace(/\n$/, '') + '\t';
        if (tag === 'tr') text = text.replace(/\t$/, '') + '\n';
      }
      // The final paragraph separator is removed before checking the exact limit.
      checkLength(text, maxChars, 1);
    }
    walk(body);
    return text.replace(/\n$/, '');
  }

  const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  class LocalBinaryData {
    async fetch({kind, filename}) {
      const value = window.localPdfAssets[kind]?.[filename];
      if (typeof value !== 'string') throw new Error('Missing local PDF resource');
      return decode(value);
    }
  }

  // A blob module and worker allow PDF.js to run from file: with connect-src 'none'.
  async function scriptUrl(name) {
    const packed = new Blob([decode(window.localPdfAssets[name])]);
    const stream = packed.stream().pipeThrough(new DecompressionStream('gzip'));
    const source = await new Response(stream).arrayBuffer();
    return URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
  }
  let pdfLibrary;
  async function loadPdfLibrary() {
    const url = await scriptUrl('pdf');
    try {
      return await import(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function extractPages(task, maxChars, progress) {
    const pdf = await task.promise;
    if (pdf.numPages > maxPages) {
      throw new ImportError(`PDF 超过 ${maxPages} 页，请拆分文件或分段粘贴。`);
    }
    let text = '';
    for (let n = 1; n <= pdf.numPages; n++) {
      progress(`正在读取 PDF，第 ${n} / ${pdf.numPages} 页`);
      const page = await pdf.getPage(n);
      const reader = page.streamTextContent().getReader();
      let pageText = '';
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        for (const item of value.items) {
          pageText += item.str + (item.hasEOL ? '\n' : '');
          if (pageText.length > maxChars + 1) {
            reader.cancel(new Error('Text limit exceeded')).catch(() => {});
            checkLength(pageText, maxChars);
          }
        }
      }
      page.cleanup();
      if (!pageText.trim()) continue;
      text += (text ? '\n\n' : '') + pageText.replace(/\n$/, '');
      checkLength(text, maxChars);
    }
    return text;
  }

  async function readPdf(bytes, maxChars, progress) {
    const pdfjs = await (pdfLibrary ??= loadPdfLibrary());
    const url = await scriptUrl('pdf.worker');
    let port, worker, task, timer;
    try {
      port = new Worker(url);
      worker = new pdfjs.PDFWorker({port, verbosity: 0});
      task = pdfjs.getDocument({
        data: bytes, worker, BinaryDataFactory: LocalBinaryData, useWorkerFetch: false,
        isEvalSupported: false, useWasm: false, useSystemFonts: true, stopAtErrors: true,
        verbosity: 0
      });
      const failure = new Promise((_, reject) => {
        port.onerror = () => reject(new ImportError('PDF 解析器启动失败，' + fallback));
        timer = setTimeout(() => reject(new ImportError('PDF 读取超时，请拆分文件或粘贴文本。')), 60000);
      });
      return await Promise.race([extractPages(task, maxChars, progress), failure]);
    } finally {
      clearTimeout(timer);
      task?.destroy().catch(() => {});
      worker?.destroy();
      port?.terminate();
      URL.revokeObjectURL(url);
    }
  }

  window.readLocalDocument = async function (file, {maxChars, maxBytes, onProgress = () => {}}) {
    const isPdf = /\.pdf$/i.test(file.name);
    if (!isPdf && !/\.docx$/i.test(file.name)) {
      throw new ImportError('仅支持 .docx 和带文字层的 .pdf，其他格式请粘贴文本。');
    }
    if (file.size > maxBytes) {
      throw new ImportError(`文件超过 ${maxBytes / MiB} MB，请拆分文件或粘贴文本。`);
    }
    if (!file.size) throw new ImportError('文件为空，' + fallback);
    try {
      onProgress(isPdf ? '正在读取 PDF…' : '正在读取 Word…');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const text = isPdf ? await readPdf(bytes, maxChars, onProgress) : await readWord(bytes, maxChars);
      if (!text.trim()) {
        throw new ImportError(isPdf
          ? 'PDF 中未找到可提取的文字，扫描件请先做 OCR 或粘贴文本。'
          : 'Word 正文中没有可提取的文字，' + fallback);
      }
      checkLength(text, maxChars);
      return text;
    } catch (error) {
      if (error instanceof ImportError) throw error;
      if (error.name === 'PasswordException') throw new ImportError('此 PDF 需要密码，' + fallback);
      throw new ImportError(`无法读取${isPdf ? ' PDF' : ' Word'} 文件，请检查文件格式或改为粘贴文本。`);
    }
  };
})();
