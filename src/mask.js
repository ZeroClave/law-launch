'use strict';
// The offline worker and the Node API run the same rules and assign the same token format.
function createMasker({limits, rules}) {
  const replace = (typeof module !== 'undefined' && module.exports ?
    require('./spans.js') : createReplacements)(limits);
  // Match against a width-folded view, but always store exact slices of the original.
  function searchable(raw) {
    let text = '';
    const offsets = [];
    for (let i = 0; i < raw.length; i++) {
      const c = raw.charCodeAt(i);
      if (c === 0xfeff || c === 0x00ad || (c >= 0x200b && c <= 0x200f) || c === 0x2060) continue;
      offsets.push(i);
      text += c >= 0xff01 && c <= 0xff5e ? String.fromCharCode(c - 0xfee0) : c === 0x3000 ? ' ' : raw[i];
    }
    return {text, offsets};
  }

  const family = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛范彭郎鲁韦昌马苗凤花方俞任袁柳唐罗薛雷贺倪汤殷毕郝安常傅齐康伍余顾孟黄萧尹姚邵汪毛戴米穆董宋熊纪舒项祝梁杜阮蓝闵季贾路江颜郭林钟徐高夏蔡田樊胡凌霍万柯卢莫房裘丁邓洪包左石崔龚程邢裴陆荣翁甄封惠段侯龙黎乔赖于温庄刘廖曾肖叶白赖周付覃邱向兰皮易申滕';
  const surname = '(?:欧阳|司马|上官|诸葛|夏侯|皇甫|令狐|慕容|[' + family + '])';
  const roles = '姓名|联系人|委托人|受托人|被告人?|原告|申请人|上诉人|代理人|负责人|法定代表人|法人代表|当事人|甲方|乙方|丙方|证人|借款人|出借人|担保人|经办人|收款人|开户名|签字|客户|律师|被执行人|被害人|嫌疑人|辩护人|自然人|被保险人|投保人|买方|卖方|承租人|出租人';
  const nameEnd = '(?=[\\s,。;:、!?()《》“”【】]|先生|女士|律师|诉|主张|要求|系|与|向|和|于|已|在|的|因|签订|签署|提交|提起|持有|请求|应|联系|身份证|电话|手机|邮箱|住址|作为|是|收取|支付|借款|委托|民间借贷|借贷|借给|起诉|$)';
  const labelledName = new RegExp('(?:' + roles + ')(?:姓名)?(?:\\([^()\\n]{1,10}\\))?[ \\t]{0,12}(?:[:为是][ \\t]{0,12})?([\\u3400-\\u9fff]{2,4}?)' + nameEnd, 'g');
  const spacedName = new RegExp('(?:' + roles + ')[ \\t]{0,12}(?::[ \\t]{0,12})?(' + surname + ' +[\\u3400-\\u9fff](?: ?[\\u3400-\\u9fff])?)' + nameEnd, 'g');
  const contextualName = new RegExp('(?:^|[\\s,。;:!?、()]|与|及|联系|通知|致|由|向|和|诉|叫|我是|代理)(' + surname + '[\\u3400-\\u9fff]{1,2}?)' + nameEnd, 'gm');
  const excluded = new Set((
    '项目 项目名 金额 余款 全额 本金 利息 担保 法院 收到 时间 日期 地点 时限 序号 合同号 年限 方式 人民 名称 材料 内容 案由 案号 责任 条款 约定 协议 ' +
    '先生 女士 个人 公司 欠款 货款 现金 支付 钱款 货物 借款 借款人 联系人 电话号 联系我 联系电话 委托 代理人 公司名 被告人 当事人 银行 银行卡 卡号 还款 总计 合计 理由 ' +
    '申请人 律师函 起诉状 证人 原告方 被告方 有限 有限责任 股份 律师 事务所 一方 双方 原告 被告 委托人 不详 未知 如下 姓名 电话 手机 身份证 地址 住址 签名 ' +
    '代理 应当 同意 承担 现在 合同 关于 联系 为准 无异议 信息 全称 其他 均为 分别 自然人 有限公司 法定代表人 有权 无权 有义务 应于 可以 须在 签订 表示 应在 应向'
  ).split(' '));
  const institutions = /[\u3400-\u9fffA-Za-z0-9()·]{2,52}?(?:股份有限公司|有限责任公司|有限公司|律师事务所|会计师事务所|合伙企业(?:\(有限合伙\))?|人民法院|人民检察院|仲裁委员会|集团公司|公司|银行(?:[\u3400-\u9fff]{2,12}?[支分]行)?)(?:[\u3400-\u9fff]{2,12}?分公司)?/g;
  const simple = [
    ['邮箱', /[A-Za-z0-9_+%.-]{1,128}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,10}\.[A-Za-z]{2,24}(?![A-Za-z])/g],
    ['身份证', /(?<!\d)\d{6}[ -]?(?:18|19|20)\d{6}[ -]?\d{3}[\dXx](?!\d)/g],
    ['电话', /(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g],
    ['身份证', /(?<!\d)\d{17}[Xx](?!\d)/g],
    ['电话', /(?<!\d)(?:\+?86[ -]?)?(?:\(0\d{2,3}\)|0\d{2,3})[ -]?\d{7,8}(?:-\d{1,6})?(?!\d)/g],
    ['银行卡', /(?<!\d)(?:\d{4}[ -]){3}\d{4}(?:[ -]?\d{1,3})?(?!\d)|(?<!\d)\d{16,19}(?!\d)/g],
    ['案号', /\(\s*(?:19|20)\d{2}\s*\)\s*[\u3400-\u9fff][\u3400-\u9fff\d ]{1,22}?\d{1,12}\s*号/g]
  ];
  const addresses = /(?:住(?=[\u3400-\u9fff]{2,8}(?:省|市|区|县|镇|村|路|街))|联系地址|通讯地址|通信地址|送达地址|户籍所在地|户籍地|注册地址|住址|地址|住所地?|现住|居住地|住在|家住)[ \t]{0,12}(?:[:为是在][ \t]{0,12})?([^,。;!\n\r\t]{3,160}?)(?=$|[,。;!\n\r\t]|[ ]{0,12}(?:联系电话|手机号?|电话|身份证|邮箱|邮编|法定代表人|联系人|案号|银行卡号?)[ :])/g;
  const tooMany = () => { throw Object.assign(new Error('匹配项过多，请缩小自定义词范围或将材料分段处理。'), {statusCode:413}); };

  function detect(text, enabled, terms) {
    const matches = [];
    const dictionary = new Map();
    function add(start, value, kind) {
      if (!value.length) return;
      if (matches.length >= limits.matches * 5) tooMany();
      matches.push({start, end: start + value.length, kind});
    }
    function remember(value, kind) {
      if (!value || dictionary.has(value) || (kind === '姓名' && excluded.has(value))) return;
      if (dictionary.size >= 1500) tooMany();
      dictionary.set(value, kind);
    }
    for (const term of terms) {
      const value = searchable(term.trim()).text;
      if (value) dictionary.set(value, '自定义');
    }
    for (const [kind, re] of simple) {
      if (enabled.has(kind)) for (const m of text.matchAll(re)) add(m.index, m[0], kind);
    }
    if (enabled.has('身份证')) {
      for (const m of text.matchAll(/身份证(?:号码?|件号)?[ :为]*(\d{18})(?!\d)/g)) {
        add(m.index + m[0].length - 18, m[1], '身份证');
      }
    }
    if (enabled.has('姓名')) {
      for (const re of [labelledName, spacedName, contextualName]) {
        for (const m of text.matchAll(re)) {
          remember(m[1], '姓名');
          if (re === spacedName) remember(m[1].replaceAll(' ', ''), '姓名');
        }
      }
    }
    if (enabled.has('机构')) {
      for (const m of text.matchAll(institutions)) {
        if (/(?:该|本|贵|对方|上述|此|其|本案|所在|一家)公司$|(?:开户|贷款|对公|收款|付款|所属)银行$/.test(m[0])) continue;
        // A closing parenthesis from the preceding field must not join an organization name.
        const raw = m[0].replace(/^[^(]*\)/, '');
        const value = raw.split(/(?:诉请|委托给|就职于|合同相对方为|供职于|委托(?!人)|公司名称为|担任|受雇于|起诉|诉被告|与被告|来自|(?:[年月日]|先生|女士)[向与由])/).pop().replace(/^(?:(?:被告人?|原告|申请人|上诉人|甲方|乙方|委托人|受托人|由|与|和|向|诉|为|在|系|单位名称|公司名称|单位|就|及|被|对|至|关于|委托|代理|通知|收款人|名称|客户))+/, '');
        const prefix = value.match(/^(.{2,4}?)(?:向|与|诉|在|系|和|是|为)/);
        const org = prefix && dictionary.has(prefix[1]) ? value.slice(prefix[0].length) : value;
        if (org.length >= 4 && !/^(?:开户银行|有限公司|律师事务所|人民法院|人民检察院)$/.test(org)) remember(org, '机构');
      }
    }
    if (enabled.has('地址')) {
      for (const m of text.matchAll(addresses)) remember(m[1].trim(), '地址');
    }
    // Repeat a named value even in sentences without the original label.
    for (const [value, kind] of dictionary) {
      for (let i = text.indexOf(value); i !== -1; i = text.indexOf(value, i + value.length)) add(i, value, kind);
    }
    return matches;
  }

  function mask(source, enabled = new Set(rules.map(r => r[0])), terms = [], extra = []) {
    if (!source.trim()) throw new Error('请先输入原文或导入文件。');
    if (source.length > limits.source) throw new Error('原文超过 5 万字符，请分段处理。');
    const {text, offsets} = searchable(source);
    // The upstream detector indexes the original text. Map rule hits back to the
    // same UTF-16 coordinates before merging overlaps, including invisible marks.
    const local = detect(text, enabled, terms).map(({start, end, kind}) => ({
      start: offsets[start], end: offsets[end - 1] + 1, kind
    }));
    return replace(source, [...local, ...extra]);
  }
  return {mask};
}
if (typeof module !== 'undefined' && module.exports) module.exports = createMasker;
