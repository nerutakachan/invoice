'use strict';

// The same synthetic invoice and geometry measurements run in both renderers.
async function sealLayoutScenario({ paper, variant, count = 6, long = false, logo = false, emptyRepresentative = false }) {
  function image(width, height, color, label) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, width - 8, height - 8);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.floor(Math.min(width, height) / 4)}px sans-serif`;
    ctx.fillText(label, width / 2, height / 2);
    return { dataUrl: canvas.toDataURL('image/png') };
  }
  const meta = { ...createEmptyInvoiceState().meta, clientName: '合成取引先株式会社', honorific: '御中',
    subject: '検証用機器・整備費用', issueDate: '2026-12-19', invoiceNo: 'QA-001', issuerName: long ? '合成発行者株式会社　検証事業部門長名称' : '合成発行者株式会社',
    representative: emptyRepresentative ? '' : long ? '代表取締役　帳票検証用長い氏名の例' : '代表者　山田太郎',
    postalCode: '000-0000', regNo: 'T0000000000000', address: long ? '東京都合成市検証町一丁目二番三号　テストビル五階　サンプル事業所' : '東京都合成市検証町1-2-3', phone: '00-0000-0000' };
  if (logo) meta.issuerLogo = image(240, 80, '#003366', 'LOGO');
  if (variant !== 'none') {
    const [w, h, mm] = variant === 'tall' ? [120, 240, 15] : variant === 'wide' ? [240, 120, 30] : [240, 240, Number(variant)];
    meta.issuerSeal = image(w, h, '#a00000', '印');
    meta.issuerSealDisplayWidth = variant === 'legacy' ? 56 : 32;
    if (variant !== 'legacy') meta.issuerSealDisplayWidthMm = mm;
  }
  appState.meta = meta;
  appState.items = Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `検証明細 ${i + 1}`, qty: '1式', cost: 1200, marginOverride: '', labor: 500, note: '', bundleId: null }));
  appState.bundles = [];
  appState.activePage = 0;
  appState.paperSize = paper;
  syncPreviewControlsFromState();
  paginateAndRenderInvoice();
  await waitForInvoicePagination();
  await document.fonts.ready;
  paginateAndRenderInvoice();
  await waitForInvoicePagination();
  return sealLayoutGeometry();
}

function sealLayoutGeometry() {
  const sheets = [...document.querySelectorAll('#paper-frame .paper-sheet')];
  const sheet = sheets[0];
  const frame = sheet.getBoundingClientRect();
  const scale = frame.width / sheet.offsetWidth;
  const bounds = element => {
    if (!element) return null;
    const r = element.getBoundingClientRect();
    return { x: (r.left - frame.left) / scale, y: (r.top - frame.top) / scale, w: r.width / scale, h: r.height / scale };
  };
  const seal = sheet.querySelector('.doc-issuer-seal');
  const style = seal && getComputedStyle(seal);
  const rows = [...sheet.querySelectorAll('.doc-invoice-meta-table tr, .doc-issuer-table tr')].map(row => [row.querySelector('th').textContent, bounds(row)]);
  const issuerInfo = sheet.querySelector('.doc-issuer-info');
  const sealBounds = bounds(seal);
  return { page: { w: sheet.offsetWidth, h: sheet.offsetHeight }, pages: sheets.length,
    rows: Object.fromEntries(rows), items: bounds(sheet.querySelector('.doc-table')), issuer: bounds(sheet.querySelector('.doc-issuer-area')),
    title: bounds(sheet.querySelector('.doc-title')), invoiceMeta: bounds(sheet.querySelector('.doc-invoice-meta-table')),
    issuerInfo: bounds(issuerInfo), client: bounds(sheet.querySelector('.doc-client-area')), logo: bounds(sheet.querySelector('.doc-issuer-logo')),
    footer: bounds(sheet.querySelector('.doc-footer')),
    sealAnchoredToIssuer: seal ? seal.offsetParent === issuerInfo && seal.parentElement === issuerInfo : true,
    seal: sealBounds, blend: style && [style.mixBlendMode, style.opacity], position: style?.position,
    pageRows: sheets.map(s => s.querySelector('.doc-table tbody').rows.length) };
}

function compareSealLayout(base, result, variant, { simple = false } = {}) {
  const issues = [];
  const close = (a, b) => Math.abs(a - b) <= 1;
  const check = (ok, message) => { if (!ok) issues.push(message); };
  const same = (a, b) => a && b && ['x', 'y', 'w', 'h'].every(key => close(a[key], b[key]));
  const overlaps = (a, b) => a && b && a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1;
  check(same(base.items, result.items), `明細表が移動 (${base.items.y.toFixed(1)} → ${result.items.y.toFixed(1)})`);
  check(same(base.issuer, result.issuer), '発行者情報の領域が変化');
  check(same(base.title, result.title), 'タイトルが変化');
  check(same(base.invoiceMeta, result.invoiceMeta), '請求書情報が変化');
  check(same(base.client, result.client), '請求先情報が変化');
  check(same(base.issuerInfo, result.issuerInfo), '発行者情報テーブルの領域が変化');
  check(same(base.footer, result.footer), 'フッターが変化');
  if (base.logo) check(same(base.logo, result.logo), 'ロゴが移動');
  check(Object.keys(base.rows).join() === Object.keys(result.rows).join(), 'ヘッダー情報の行が増減');
  check(result.title.y + result.title.h <= result.invoiceMeta.y + 1 && result.invoiceMeta.y + result.invoiceMeta.h <= result.client.y + 1 &&
    result.invoiceMeta.y + result.invoiceMeta.h <= result.issuer.y + 1, '請求書情報がヘッダーの独立した行に配置されていない');
  check(result.invoiceMeta.x >= result.issuer.x - 1 && result.invoiceMeta.x + result.invoiceMeta.w <= result.issuer.x + result.issuer.w + 1, '請求書情報が右列に整列していない');
  for (const [label, rect] of Object.entries(base.rows)) check(same(rect, result.rows[label]), `${label}の行が変化`);
  check(base.pages === result.pages && JSON.stringify(base.pageRows) === JSON.stringify(result.pageRows), 'ページ分割が変化');
  if (variant !== 'none') {
    const s = result.seal;
    const mm = variant === 'tall' ? 15 : variant === 'wide' ? 30 : Number(variant);
    const width = variant === 'legacy' || simple ? 56 : mm * 96 / 25.4;
    const height = width * (variant === 'tall' ? 2 : variant === 'wide' ? .5 : 1);
    check(s && close(s.w, width) && close(s.h, height), '表示寸法・縦横比が不一致');
    check(result.position === 'absolute' && result.blend?.join(',') === 'multiply,1', '絶対配置・乗算が不一致');
    check(result.sealAnchoredToIssuer, '印影が発行者情報から独立していない');
    if (s) {
      check(s.x >= -1 && s.y >= -1 && s.x + s.w <= result.page.w + 1 && s.y + s.h <= result.page.h + 1, '用紙外へはみ出し');
      check(s.x >= result.issuer.x - 1 && s.x + s.w <= result.issuer.x + result.issuer.w + 1, '発行者欄の左右へはみ出し');
      check(!overlaps(s, result.client), '宛先側へ重なる');
      check(!overlaps(s, result.invoiceMeta), '請求日・請求番号へ重なる');
      check(!overlaps(s, result.logo), 'ロゴへ重なる');
      check(!overlaps(s, result.items), '明細表へ重なる');
    }
  }
  return issues;
}

module.exports = { sealLayoutScenario, sealLayoutGeometry, compareSealLayout };
