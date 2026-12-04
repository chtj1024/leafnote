'use strict';
const $ = id => document.getElementById(id);
const M = window.Markdown;
const paths = {
  search:'m21 21-4.5-4.5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0',
  plus:'M12 5v14M5 12h14', lock:'M6 10h12v11H6zM8 10V6a4 4 0 0 1 8 0v4',
  upload:'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5', download:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
  moon:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10', sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  sidebar:'M3 4h18v16H3zM9 4v16M5.5 8h1M5.5 12h1',
  star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z',
  more:'M5 12h.01M12 12h.01M19 12h.01', code:'m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16',
  copy:'M8 8h13v13H8zM16 8V3H3v13h5', folder:'M3 6h7l2 3h9v11H3z',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  grip:'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  alignLeft:'M4 6h16M4 12h10M4 18h14',
  alignCenter:'M4 6h16M7 12h10M5 18h14',
  alignRight:'M4 6h16M10 12h10M6 18h14'
};
function icon(name) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.plus}"${name === 'grip' || name === 'more' ? ' stroke-width="3"' : ''}/></svg>`; }
function icons(root = document) { root.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon)); }
icons();
const TYPES = [
  ['paragraph','T','텍스트','편하게 생각을 적어보세요','text paragraph'],
  ['h1','H₁','제목 1','크고 선명한 제목','heading title'],
  ['h2','H₂','제목 2','내용을 나누는 중간 제목','heading title'],
  ['h3','H₃','제목 3','작은 주제의 제목','heading title'],
  ['todo','☑','체크리스트','하나씩 해내는 작은 일들','todo check task'],
  ['bullet','•','글머리 목록','순서 없이 정리하기','bullet list'],
  ['number','1.','번호 목록','차근차근 순서대로','number list'],
  ['table','▦','표','행과 열로 내용을 정리하기','table grid'],
  ['quote','“','인용문','기억해두고 싶은 문장','quote'],
  ['code','</>','코드','코드를 있는 그대로','code'],
  ['divider','―','구분선','잠깐 숨을 고르는 선','divider line']
];
let active = null, blocks = [], token = '', sourceMode = false;
let dirty = false, generation = 0, saving = null, saveTimer, fileBusy = false;
let lastSavedMarkdown = '', lastSavedBlockMarkdown = '';
let menuBlock = null, menuIndex = 0, menuMatches = TYPES, menuFromSlash = false, menuQuery = '', pendingSlashEnter = null;
let dragged = null, toastTimer, history = [], historyIndex = -1, lastHistoryTime = 0, lastHistoryKind = '';
let lastSelection = null, leaveResolver = null;
let selectedTableCell = null, selectingText = false, tableSelection = null, tableDrag = null;
const safe = fn => (...args) => Promise.resolve().then(() => fn(...args)).catch(err => toast(err.message));
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5500); }
async function api(url, method = 'GET', data) {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Leafnote-Token': token }, body: data === undefined ? undefined : JSON.stringify(data) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || '요청을 처리하지 못했습니다.');
  return value;
}
function editable(id) { return document.querySelector(`.block[data-id="${id}"] .content`); }
function blockElement(id) { return document.querySelector(`.block[data-id="${id}"]`); }
function fresh(b) { return { ...b, id: crypto.randomUUID() }; }
function ensureTrailingParagraph(items = blocks) {
  if (items.at(-1)?.type === 'image') items.push(fresh({type:'paragraph',text:''}));
  return items;
}
function fromMarkdown(text) { return ensureTrailingParagraph(M.parse(text).map(fresh)); }
function domMarkdown(node) {
  if (node.nodeType === 3) return node.textContent.replace(/\u00a0/g, ' ');
  if (node.nodeType !== 1) return '';
  if (node.tagName === 'BR') return '\n';
  let text = Array.from(node.childNodes).map(domMarkdown).join('');
  if (node.tagName === 'CODE') return '`' + text + '`';
  if (node.tagName === 'A' && /^(https?:\/\/|mailto:)/i.test(node.getAttribute('href') || '')) return '[' + text + '](' + node.getAttribute('href') + ')';
  if (!text) return '';
  if (node.tagName === 'B' || node.tagName === 'STRONG' || node.style.fontWeight === 'bold' || Number(node.style.fontWeight) >= 600) text = '**' + text + '**';
  if (node.tagName === 'I' || node.tagName === 'EM' || node.style.fontStyle === 'italic') text = '*' + text + '*';
  if (['S','STRIKE','DEL'].includes(node.tagName) || node.style.textDecoration.includes('line-through')) text = '~~' + text + '~~';
  if (node.tagName === 'U' || node.style.textDecoration.includes('underline')) text = '<u>' + text + '</u>';
  const color = M.normalizeColor(node.tagName === 'FONT' ? node.getAttribute('color') : node.style.color);
  if (color) text = '<span style="color:' + color + '">' + text + '</span>';
  const highlight = M.normalizeColor(node.style.backgroundColor) || (node.tagName === 'MARK' ? '#d8cfad' : null);
  if (highlight) text = '<mark style="background-color:' + highlight + '">' + text + '</mark>';
  if (node.tagName === 'DIV' || node.tagName === 'P') return '\n' + text;
  return text;
}
function syncBlocks() {
  if (sourceMode) return;
  for (const b of blocks) {
    if (b.type === 'table') {
      blockElement(b.id)?.querySelectorAll('.table-cell').forEach(cell => {
        const empty = !cell.textContent && (!cell.querySelectorAll || cell.querySelectorAll('br').length <= 1);
        b.rows[Number(cell.dataset.row)][Number(cell.dataset.col)] = empty ? '' : Array.from(cell.childNodes).map(domMarkdown).join('').replace(/\n$/, '');
      });
      continue;
    }
    const el = editable(b.id);
    if (el) b.text = b.type === 'code' ? el.innerText.replace(/\r/g, '').replace(/\n$/, '') : Array.from(el.childNodes).map(domMarkdown).join('').replace(/\n$/, '');
    const lang = blockElement(b.id)?.querySelector('.code-language');
    if (lang) b.language = lang.value;
  }
}
function markdown() { if (sourceMode) return $('source').value; syncBlocks(); return M.stringify(blocks); }
function imageUrl(b) { return active?.id ? `/api/documents/${active.id}/image?src=${encodeURIComponent(b.src)}` : ''; }
function renderBlocks() {
  allSelected = false; selectionLocked = false; tableSelection = null; tableDrag = null;
  ensureTrailingParagraph();
  $('selectionToolbar').hidden = true; $('tableToolbar').hidden = true; lastSelection = null;
  let number = 0;
  $('editor').innerHTML = blocks.map(b => {
    number = b.type === 'number' ? number + 1 : 0;
    const label = TYPES.find(t => t[0] === b.type)?.[2] || '텍스트';
    const handle = `<button class="handle" draggable="true" aria-label="${label} 블록 이동 또는 종류 변경" title="드래그하여 이동 · 클릭하여 종류 변경">${icon('grip')}</button>`;
    if (b.type === 'table') {
      const rowHtml = (row,r) => '<tr>' + row.map((text,c) => {
        const tag = r === 0 ? 'th' : 'td', align = M.cellAlign(b, r, c);
        return `<${tag} style="text-align:${align}"><div class="table-cell" contenteditable="true" role="textbox" aria-label="표 ${r + 1}행 ${c + 1}열" aria-multiline="true" spellcheck="false" data-row="${r}" data-col="${c}">${M.inline(text)}</div></${tag}>`;
      }).join('') + '</tr>';
      return `<div class="block table" data-id="${b.id}">${handle}<div class="table-container"><div class="table-scroll"><table aria-label="편집 가능한 표"><thead>${rowHtml(b.rows[0],0)}</thead><tbody>${b.rows.slice(1).map((row,r) => rowHtml(row,r + 1)).join('')}</tbody></table></div><div class="table-tools" role="toolbar" aria-label="표 편집"><button data-table-action="add-row">+ 행</button><button data-table-action="add-column">+ 열</button><span class="tool-divider"></span><button data-table-action="remove-row" ${b.rows.length <= 1 ? 'disabled' : ''}>행 삭제</button><button data-table-action="remove-column" ${b.rows[0].length <= 1 ? 'disabled' : ''}>열 삭제</button><span class="tool-divider"></span><button data-table-action="align-left" title="왼쪽 정렬" aria-label="왼쪽 정렬">${icon('alignLeft')}</button><button data-table-action="align-center" title="가운데 정렬" aria-label="가운데 정렬">${icon('alignCenter')}</button><button data-table-action="align-right" title="오른쪽 정렬" aria-label="오른쪽 정렬">${icon('alignRight')}</button><span class="tool-divider"></span><button data-table-action="remove-table" class="danger" title="표 전체 삭제 · Ctrl+Z로 복원">표 삭제</button><button data-table-action="leave" title="표 아래에 쓰기 · Ctrl+Enter">표 아래에 쓰기</button></div></div></div>`;
    }
    let prefix = '';
    if (b.type === 'todo') prefix = `<input type="checkbox" ${b.checked ? 'checked' : ''} aria-label="할 일 완료">`;
    if (b.type === 'bullet') prefix = '<span class="prefix">•</span>';
    if (b.type === 'number') prefix = `<span class="prefix">${number}.</span>`;
    if (b.type === 'divider') return `<div class="block divider" data-id="${b.id}" tabindex="0" aria-label="구분선">${handle}<hr></div>`;
    if (b.type === 'image') {
      const alt = M.escape(b.alt || '');
      return `<div class="block image" data-id="${b.id}" tabindex="0" aria-label="이미지${alt ? ': ' + alt : ''}">${handle}<figure><img src="${M.escape(imageUrl(b))}" alt="${alt}" loading="lazy" decoding="async" draggable="false"><span class="image-missing" hidden>이미지를 찾을 수 없어요</span><button type="button" class="image-remove" data-image-action="remove" title="이미지 삭제 · Ctrl+Z로 복원" aria-label="이미지 삭제">삭제</button></figure></div>`;
    }
    const lang = b.type === 'code' ? `<input class="code-language" value="${M.escape(b.language || '')}" placeholder="언어 (예: javascript)" aria-label="코드 언어" maxlength="40">` : '';
    const content = b.type === 'code' ? M.escape(b.text) : M.inline(b.text);
    return `<div class="block ${b.type}${b.checked ? ' done' : ''}" data-id="${b.id}" style="margin-left:${(b.indent || 0) * 22}px">${handle}${lang}${prefix}<div class="content" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${label} 블록" spellcheck="false">${content}</div></div>`;
  }).join('');
  updateCount();
}
function focusBlock(id, end = false) {
  const row = blockElement(id);
  const cells = row?.querySelectorAll('.table-cell');
  const el = cells?.length ? (end ? cells[cells.length - 1] : cells[0]) : editable(id) || row;
  if (!el) return;
  el.focus();
  if (el.classList.contains('content') || el.classList.contains('table-cell')) {
    const range = document.createRange(); range.selectNodeContents(el); range.collapse(!end);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  }
}
function updateCount() {
  const plain = value => { const box = document.createElement('div'); box.innerHTML = M.inline(value); return box.textContent; };
  const text = sourceMode ? $('source').value : blocks.map(b => b.type === 'table' ? b.rows.flat().map(plain).join(' ') : b.type === 'code' ? b.text : plain(b.text)).join(' ');
  $('wordCount').textContent = text.replace(/\s/g, '').length.toLocaleString('ko-KR') + '자';
}
function setStatus(text, error = false) { $('saveStatus').classList.toggle('error', error); $('saveStatus').innerHTML = '<i></i>'; $('saveStatus').append(document.createTextNode(text)); }
function snapshot() { return { blocks: JSON.parse(JSON.stringify(blocks)) }; }
function recordHistory(kind = 'edit') {
  if (sourceMode) return;
  const snap = snapshot(), now = Date.now();
  if (JSON.stringify(history[historyIndex]) === JSON.stringify(snap)) return;
  history = history.slice(0, historyIndex + 1);
  if (kind === 'typing' && lastHistoryKind === 'typing' && now - lastHistoryTime < 650 && historyIndex > 0) history[historyIndex] = snap;
  else { history.push(snap); if (history.length > 100) history.shift(); historyIndex = history.length - 1; }
  lastHistoryTime = now; lastHistoryKind = kind;
}
function hasFile() { return !!active?.id; }
function scheduleSave() {
  clearTimeout(saveTimer);
  setStatus(hasFile() ? '저장 대기 중…' : '저장되지 않음');
  if (hasFile() && !fileBusy) saveTimer = setTimeout(() => flush().catch(() => {}),650);
}
function changed(kind = 'edit') {
  if (!active) return;
  dirty = true; generation++; updateCount(); recordHistory(kind); scheduleSave();
}
function saveContent() {
  const content = markdown(), blockContent = sourceMode ? M.stringify(fromMarkdown(content)) : content;
  const contentChanged = content !== (sourceMode ? lastSavedMarkdown.replace(/\r\n?/g,'\n') : lastSavedBlockMarkdown);
  return {content,blockContent,text:contentChanged ? content : lastSavedMarkdown,contentChanged};
}
function updateFileInfo() {
  $('fileTitle').textContent = active.title;
  $('filePath').textContent = active.path || '';
  $('filePath').title = active.path || '';
  document.title = active.title + ' · Leafnote';
}
function savedDocument(updated, version, content) {
  active = {...active,...updated}; lastSavedMarkdown = content.text; lastSavedBlockMarkdown = content.blockContent;
  if (generation === version) { dirty=false; setStatus('저장됨'); }
  else scheduleSave();
  updateFileInfo();
  window.history.replaceState(null,'',active.id ? '/?document='+encodeURIComponent(active.id) : '/');
}
async function flush() {
  if (saving) { await saving; if (dirty) return flush(); return true; }
  if (!dirty || !hasFile()) return true;
  const id = active.id, version = generation, content = saveContent();
  if (!content.contentChanged) { dirty=false; setStatus('저장됨'); return true; }
  setStatus('저장 중…');
  saving = (async () => {
    try {
      const updated = await api('/api/documents/'+id,'PUT',{revision:active.revision,markdown:content.text});
      savedDocument(updated,version,content);
    } catch (err) { setStatus('저장 실패',true); toast(err.message); throw err; }
    finally { saving=null; }
  })();
  await saving;
  if (dirty) return flush();
  return true;
}
async function saveAs() {
  clearTimeout(saveTimer);
  try {
    if (saving) { try { await saving; } catch {} }
    const version=generation,content=saveContent();
    saving=(async()=>{
      try {
        const updated=await api('/api/save-as','POST',{id:active.id,revision:active.revision,markdown:content.text,format:active.format});
        if (updated.cancelled) return false;
        savedDocument(updated,version,content); return true;
      } finally { saving=null; }
    })();
    const saved=await saving;
    if (saved && dirty) await flush();
    return saved;
  } catch(err) { setStatus('저장 실패',true);toast(err.message);throw err; }
}
async function save() { return hasFile() ? flush() : saveAs(); }
function installDocument(doc) {
  active=doc; blocks=fromMarkdown(doc.markdown); dirty=false; generation++; sourceMode=false; lastSelection=null; selectedTableCell=null;
  setFontSize(appFontSize,false);
  $('source').hidden=true; $('editor').hidden=false;
  $('sourceToggle').innerHTML=icon('code')+'<span>마크다운 보기</span>';
  $('loading').hidden=true; $('documentScroll').hidden=false; $('documentScroll').scrollTop=0;
  closePopups(); renderBlocks(); updateFileInfo(); setStatus(hasFile() ? '저장됨' : '새 문서');
  lastSavedMarkdown=doc.markdown; lastSavedBlockMarkdown=markdown();
  history=[snapshot()]; historyIndex=0; lastHistoryKind='';
  window.history.replaceState(null,'',doc.id ? '/?document='+encodeURIComponent(doc.id) : '/');
}
function blankDocument() { installDocument({id:null,title:'제목 없는 문서',path:null,revision:0,markdown:''}); }
async function confirmLeaving() {
  if (saving) { try { await saving; } catch {} }
  if (!dirty) return true;
  let failed=false;
  if (hasFile()) { try { await flush(); return true; } catch { failed=true; } }
  $('unsavedDescription').textContent = failed ? '원본 파일에 저장하지 못했습니다. 다른 이름으로 저장해서 변경 내용을 보관할 수 있습니다.' : '이 문서의 변경 내용을 파일에 저장할 수 있습니다.';
  $('saveLeave').textContent=failed ? '다른 이름으로 저장' : '저장';
  const choice=await new Promise(resolve=>{leaveResolver=resolve;$('unsavedDialog').showModal();});
  if (choice==='discard') return true;
  if (choice!=='save') return false;
  return failed ? saveAs() : save();
}
const FILE_BUTTONS = ['newFile','openFile','saveFile','saveAsButton','exportPdfButton'];
async function exportPdf() {
  setStatus('PDF 내보내는 중…');
  try {
    const result = await api('/api/export-pdf','POST',{id:active.id,title:active.title,markdown:markdown()});
    if (!result.cancelled) toast('PDF로 내보냈습니다: ' + result.path);
  } finally { setStatus(!dirty ? (hasFile() ? '저장됨' : '새 문서') : hasFile() ? '저장 대기 중…' : '저장되지 않음'); }
}
async function fileOperation(fn) {
  if (fileBusy || !active) return;
  fileBusy=true; clearTimeout(saveTimer); closePopups();
  for (const id of FILE_BUTTONS) $(id).disabled=true;
  try { return await fn(); }
  finally {
    fileBusy=false;
    for (const id of FILE_BUTTONS) $(id).disabled=false;
    if (dirty && hasFile()) scheduleSave();
  }
}
async function newDocument() { if (await confirmLeaving()) { blankDocument(); focusBlock(blocks[0].id); } }
async function openDocument() {
  if (!await confirmLeaving()) return;
  const doc=await api('/api/choose-open','POST',{});
  if (doc.cancelled) return;
  if (doc.id!==active?.id && await focusOpenWindow(doc.id)) return;
  installDocument(doc);
}
function focusOpenWindow(id) {
  const webview=window.chrome?.webview;
  if (!webview||!id) return Promise.resolve(false);
  return new Promise(resolve=>{
    const finish=result=>{ clearTimeout(timer); webview.removeEventListener('message',reply); resolve(result); };
    const reply=event=>{ if(typeof event.data==='string'&&event.data.startsWith('leafnote-focus-result:')) finish(event.data.endsWith(':1')); };
    const timer=setTimeout(()=>finish(false),1500);
    webview.addEventListener('message',reply);
    webview.postMessage('leafnote-focus-document:'+id);
  });
}
function closePopups() { ['fileMenu','blockMenu','highlightMenu','selectionToolbar','tableToolbar'].forEach(id=>$(id).hidden=true); menuBlock=null; }
function menuOptions(query = '') {
  const q = query.normalize('NFKC').trim().toLowerCase();
  if (q !== menuQuery) { menuIndex = 0; menuQuery = q; }
  const exact = q ? TYPES.filter(t => [t[0],t[2],...t[4].split(' ')].some(name => name.toLowerCase() === q)) : [];
  menuMatches = exact.length ? exact : TYPES.filter(t => [t[0],t[2],t[4]].some(name => name.toLowerCase().includes(q)));
  menuIndex = Math.min(menuIndex, Math.max(0, menuMatches.length - 1));
  $('blockOptions').innerHTML = menuMatches.length ? menuMatches.map((t, i) => `<button class="block-option ${i === menuIndex ? 'active' : ''}" data-type="${t[0]}" role="menuitem"><span class="block-symbol">${M.escape(t[1])}</span><span><strong>${t[2]}</strong><small>${t[3]}</small></span></button>`).join('') : '<p class="muted" style="padding:9px">일치하는 블록이 없어요.</p>';
  // The menu can hide the block being typed in, so echo what was typed after the "/".
  $('menuQuery').hidden = !menuFromSlash; $('menuQuery').textContent = '/' + query;
  positionBlockMenu();
}
// Keep the menu beside the block, never over it: below if it fits, else above, else the roomier side.
let menuPlacement = null;
function positionBlockMenu() {
  const menu = $('blockMenu'), row = menuBlock && blockElement(menuBlock);
  if (menu.hidden || !row) return;
  const rect = row.getBoundingClientRect(), gap = 6, margin = 10;
  const below = innerHeight - rect.bottom - gap - margin, above = rect.top - gap - margin;
  menu.style.maxHeight = '';
  const natural = menu.offsetHeight;
  // Choose a side once per opening so the menu does not jump while the list is filtered.
  menuPlacement ||= natural <= below || (natural > above && below >= above) ? 'below' : 'above';
  const placeBelow = menuPlacement === 'below';
  const room = Math.max(80,Math.min(440,placeBelow ? below : above)), height = Math.min(natural,room);
  menu.style.maxHeight = room + 'px';
  menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - 282)) + 'px';
  menu.style.top = Math.max(8, placeBelow ? rect.bottom + gap : rect.top - gap - height) + 'px';
}
function showBlockMenu(id, slash = false) {
  closePopups(); menuBlock = id; menuFromSlash = slash; menuIndex = 0; menuPlacement = null; menuOptions();
  $('blockMenu').hidden = false;
  positionBlockMenu();
}
function updateSlashMenu(target) {
  const el = target.closest('.content');
  if (!el) return;
  const row = el.closest('.block');
  if (row.classList.contains('code')) return;
  if (el.textContent.startsWith('/')) {
    if (menuBlock !== row.dataset.id || $('blockMenu').hidden) showBlockMenu(row.dataset.id,true);
    menuOptions(el.textContent.slice(1));
  } else if (menuFromSlash) { $('blockMenu').hidden = true; menuBlock = null; }
}
function convertBlock(type) {
  if (!menuBlock) return;
  syncBlocks(); const id = menuBlock, b = blocks.find(b => b.id === id);
  if (!b) return closePopups();
  if (b.type === 'image') { closePopups(); toast('이미지는 다른 블록으로 바꿀 수 없어요.'); return; }
  if (menuFromSlash) b.text = b.text.replace(/^\/[^\n]*/, '');
  if (b.type === 'table' && type !== 'table') { b.text = b.rows.map(row => row.join('\t')).join('\n'); delete b.rows; delete b.aligns; delete b.cellAligns; }
  if (type === 'table' && b.type !== 'table') { b.rows = [[b.text,'',''],['','',''],['','','']]; b.aligns = [null,null,null]; b.text = ''; }
  b.type = type; b.checked = false; b.indent = 0; closePopups();
  if (type === 'divider') {
    const next = fresh({ type:'paragraph', text:'' }); blocks.splice(blocks.indexOf(b) + 1, 0, next);
    renderBlocks(); focusBlock(next.id);
  } else { renderBlocks(); focusBlock(id, true); }
  changed();
}
function focusTableCell(id, row, col, end = false) {
  const el = blockElement(id)?.querySelector(`.table-cell[data-row="${row}"][data-col="${col}"]`);
  if (!el) return;
  el.focus(); const range = document.createRange(); range.selectNodeContents(el); range.collapse(!end);
  // Anchor the caret inside a text node so line detection (caretOnEdgeLine) can measure it.
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = null, node;
  while ((node = walker.nextNode())) { if (!text || end) text = node; if (!end) break; }
  if (text) { range.setStart(text, end ? text.length : 0); range.collapse(true); }
  const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
  selectedTableCell = {id,row,col};
}
function leaveTable(b) {
  const index = blocks.indexOf(b) + 1, existing = blocks[index];
  if (existing?.type === 'paragraph' && !existing.text) { focusBlock(existing.id); return; }
  const next = fresh({type:'paragraph',text:''}); blocks.splice(index,0,next);
  renderBlocks(); focusBlock(next.id); changed();
}
function tableSelectionRange(sel = tableSelection) {
  if (!sel) return null;
  const b = blocks.find(item => item.id === sel.id && item.type === 'table');
  if (!b || !b.rows?.length || !b.rows[0]?.length) return null;
  const maxR = b.rows.length - 1, maxC = b.rows[0].length - 1;
  const sr = Math.max(0, Math.min(sel.startRow, maxR)), er = Math.max(0, Math.min(sel.endRow, maxR));
  const sc = Math.max(0, Math.min(sel.startCol, maxC)), ec = Math.max(0, Math.min(sel.endCol, maxC));
  return { b, r1: Math.min(sr, er), r2: Math.max(sr, er), c1: Math.min(sc, ec), c2: Math.max(sc, ec) };
}
function selectedTableTargets(b) {
  const range = tableSelection?.id === b.id ? tableSelectionRange() : null;
  if (range) {
    const cells = [];
    for (let r = range.r1; r <= range.r2; r++) for (let c = range.c1; c <= range.c2; c++) cells.push([r, c]);
    return cells;
  }
  if (selectedTableCell?.id === b.id && b.rows?.length && b.rows[0]?.length) {
    return [[Math.min(selectedTableCell.row, b.rows.length - 1), Math.min(selectedTableCell.col, b.rows[0].length - 1)]];
  }
  return [];
}
function cleanCellAligns(b) {
  if (!b.cellAligns || !b.cellAligns.some(row => row.some(Boolean))) delete b.cellAligns;
}
function normalizeTableAligns(b, cells, align) {
  if (!['left','center','right'].includes(align) || !cells.length || !b.rows?.length || !b.rows[0]?.length) return;
  const rows = b.rows.length, cols = b.rows[0].length;
  const eff = Array.from({length: rows}, (_, r) => Array.from({length: cols}, (_, c) => M.cellAlign(b, r, c)));
  for (const [r, c] of cells) if (eff[r]?.[c] !== undefined) eff[r][c] = align;
  b.aligns = Array.from({length: cols}, (_, c) => b.aligns?.[c] || null);
  const overrides = Array.from({length: rows}, () => Array(cols).fill(null));
  let hasOverride = false;
  for (let c = 0; c < cols; c++) {
    const first = eff[0][c];
    if (eff.every(row => row[c] === first)) {
      b.aligns[c] = first === 'left' ? null : first;
    } else {
      const base = ['left','center','right'].includes(b.aligns[c]) ? b.aligns[c] : 'left';
      for (let r = 0; r < rows; r++) if (eff[r][c] !== base) { overrides[r][c] = eff[r][c]; hasOverride = true; }
    }
  }
  if (hasOverride) b.cellAligns = overrides; else delete b.cellAligns;
}
function commonTableAlign(b, cells) {
  if (!b || !cells.length) return null;
  const first = M.cellAlign(b, cells[0][0], cells[0][1]);
  return cells.every(([r, c]) => M.cellAlign(b, r, c) === first) ? first : null;
}
function updateTableAlignButtons(b) {
  const cells = b ? selectedTableTargets(b) : [];
  const activeAlign = commonTableAlign(b, cells);
  const el = b && blockElement(b.id);
  el?.querySelectorAll('[data-table-action^="align-"]').forEach(btn => btn.classList.toggle('active', btn.dataset.tableAction === 'align-' + activeAlign));
  $('tableToolbar').querySelectorAll('[data-table-align]').forEach(btn => btn.classList.toggle('active', !!tableSelection && btn.dataset.tableAlign === activeAlign));
}
function showTableToolbar() {
  const toolbar = $('tableToolbar'), range = tableSelectionRange();
  if (!range || tableDrag?.active || !active || sourceMode || document.querySelector('dialog[open]')) { toolbar.hidden = true; return; }
  const el = blockElement(range.b.id), selected = el ? Array.from(el.querySelectorAll('th.cell-selected,td.cell-selected')) : [];
  if (!selected.length) { toolbar.hidden = true; return; }
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const cell of selected) {
    const r = cell.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    left = Math.min(left, r.left); right = Math.max(right, r.right);
    top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom);
  }
  const viewport = $('documentScroll').getBoundingClientRect();
  if (!isFinite(left) || bottom <= viewport.top || top >= viewport.bottom) { toolbar.hidden = true; return; }
  updateTableAlignButtons(range.b);
  toolbar.hidden = false;
  toolbar.style.left = Math.max(8, Math.min((left + right) / 2 - toolbar.offsetWidth / 2, innerWidth - toolbar.offsetWidth - 8)) + 'px';
  const above = top - toolbar.offsetHeight - 8;
  const y = above >= Math.max(8, viewport.top + 4) ? above : bottom + 8;
  toolbar.style.top = Math.max(8, Math.min(y, innerHeight - toolbar.offsetHeight - 8)) + 'px';
}
function renderTableSelection() {
  $('editor').querySelectorAll('th.cell-selected,td.cell-selected').forEach(td => td.classList.remove('cell-selected'));
  $('editor').querySelectorAll('.block.table.has-cell-selection').forEach(el => el.classList.remove('has-cell-selection'));
  const range = tableSelectionRange();
  if (!range) { tableSelection = null; $('tableToolbar').hidden = true; return; }
  const el = blockElement(range.b.id);
  if (!el) return;
  el.classList.toggle('has-cell-selection', true);
  el.querySelectorAll('.table-cell').forEach(cell => {
    const r = Number(cell.dataset.row), c = Number(cell.dataset.col);
    if (r >= range.r1 && r <= range.r2 && c >= range.c1 && c <= range.c2) cell.parentElement?.classList.toggle('cell-selected', true);
  });
  updateTableAlignButtons(range.b);
}
function clearTableSelection() {
  if (!tableSelection) return;
  const id = tableSelection.id;
  tableSelection = null;
  $('editor').querySelectorAll('th.cell-selected,td.cell-selected').forEach(td => td.classList.remove('cell-selected'));
  $('editor').querySelectorAll('.block.table.has-cell-selection').forEach(el => el.classList.remove('has-cell-selection'));
  $('tableToolbar').hidden = true;
  if (selectedTableCell?.id === id) updateTableAlignButtons(blocks.find(b => b.id === id));
}
function alignTableSelection(b, align) {
  syncBlocks();
  const cells = selectedTableTargets(b);
  if (!cells.length) return;
  normalizeTableAligns(b, cells, align);
  const el = blockElement(b.id);
  el?.querySelectorAll('.table-cell').forEach(cell => {
    const td = cell.parentElement;
    if (td) td.style.textAlign = M.cellAlign(b, Number(cell.dataset.row), Number(cell.dataset.col));
  });
  updateTableAlignButtons(b);
  changed();
}
// Backspace/Delete on a cell range: whole rows or whole columns are removed,
// the whole table removes the table, and any other range only clears its text.
function clearSelectedTableCells() {
  const range = tableSelectionRange(); if (!range) return;
  const {b, r1, r2, c1, c2} = range;
  const fullRows = c1 === 0 && c2 === b.rows[0].length - 1, fullCols = r1 === 0 && r2 === b.rows.length - 1;
  if (fullRows && fullCols) { tableAction(b, 'remove-table'); return; }
  syncBlocks(); recordHistory();
  let row = r1, col = c1;
  if (fullRows) {
    const count = r2 - r1 + 1;
    b.rows.splice(r1, count);
    if (b.cellAligns) { b.cellAligns.splice(r1, count); cleanCellAligns(b); }
    row = Math.min(r1, b.rows.length - 1); col = 0;
  } else if (fullCols) {
    const count = c2 - c1 + 1;
    b.rows.forEach(cells => cells.splice(c1, count));
    if (b.aligns) b.aligns.splice(c1, count);
    if (b.cellAligns) { b.cellAligns.forEach(cells => cells.splice(c1, count)); cleanCellAligns(b); }
    row = 0; col = Math.min(c1, b.rows[0].length - 1);
  } else {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) b.rows[r][c] = '';
  }
  renderBlocks(); focusTableCell(b.id, row, col); changed();
}
function nearestTableCell(blockEl, x, y) {
  const rows = Array.from(blockEl.querySelectorAll('tr'));
  if (!rows.length) return null;
  let bestRow = rows[0], bestDist = Infinity;
  for (const tr of rows) {
    const rect = tr.getBoundingClientRect();
    const dist = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    if (dist < bestDist) { bestDist = dist; bestRow = tr; }
  }
  const cells = Array.from(bestRow.querySelectorAll('.table-cell'));
  if (!cells.length) return null;
  let bestCell = cells[0]; bestDist = Infinity;
  for (const cell of cells) {
    const rect = (cell.parentElement || cell).getBoundingClientRect();
    const dist = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
    if (dist < bestDist) { bestDist = dist; bestCell = cell; }
  }
  return bestCell;
}
function tableAction(b, action) {
  if (action.startsWith('align-')) { alignTableSelection(b, action.slice(6)); return; }
  syncBlocks();
  if (action === 'remove-table') {
    recordHistory(); closePopups(); clearTableSelection();
    const index = blocks.indexOf(b); if (index < 0) return;
    blocks.splice(index,1);
    if (!blocks.length) blocks.push(fresh({type:'paragraph',text:''}));
    selectedTableCell = null; lastSelection = null;
    renderBlocks(); focusBlock(blocks[Math.min(index,blocks.length - 1)].id); changed();
    toast('표를 삭제했습니다. Ctrl+Z로 되돌릴 수 있어요.'); return;
  }
  const selected = selectedTableCell?.id === b.id ? selectedTableCell : {row:b.rows.length - 1,col:b.rows[0].length - 1};
  let row = Math.min(selected.row,b.rows.length - 1), col = Math.min(selected.col,b.rows[0].length - 1);
  if (action === 'leave') { leaveTable(b); return; }
  if (action === 'add-row') { row++; b.rows.splice(row,0,Array(b.rows[0].length).fill('')); if (b.cellAligns) b.cellAligns.splice(row,0,Array(b.rows[0].length).fill(null)); }
  if (action === 'add-column') { col++; b.rows.forEach(r => r.splice(col,0,'')); b.aligns.splice(col,0,null); if (b.cellAligns) b.cellAligns.forEach(r => r.splice(col,0,null)); }
  if (action === 'remove-row') { if (b.rows.length <= 1) return; b.rows.splice(row,1); if (b.cellAligns) { b.cellAligns.splice(row,1); cleanCellAligns(b); } row = Math.min(row,b.rows.length - 1); }
  if (action === 'remove-column') { if (b.rows[0].length <= 1) return; b.rows.forEach(r => r.splice(col,1)); b.aligns.splice(col,1); if (b.cellAligns) { b.cellAligns.forEach(r => r.splice(col,1)); cleanCellAligns(b); } col = Math.min(col,b.rows[0].length - 1); }
  renderBlocks(); focusTableCell(b.id,row,col); changed();
}
function tableKeydown(e,b,cell) {
  const row = Number(cell.dataset.row), col = Number(cell.dataset.col), cols = b.rows[0].length;
  if (e.isComposing || e.keyCode === 229) return;
  const direction = {ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]}[e.key];
  if (direction) {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const selection = getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed || !cell.contains(selection.anchorNode)) return;
    // Horizontal arrows keep editing text until the caret reaches a cell edge.
    if (e.key === 'ArrowLeft' && !selectionAtStart(cell)) return;
    if (e.key === 'ArrowRight' && !selectionAtEnd(cell)) return;
    // Vertical arrows move between lines inside a multi-line cell first.
    if (e.key === 'ArrowUp' && !caretOnFirstLine(cell)) return;
    if (e.key === 'ArrowDown' && !caretOnLastLine(cell)) return;
    e.preventDefault(); syncBlocks();
    const nextRow = row + direction[0], nextCol = col + direction[1];
    if (nextRow < 0) {
      const previous = blocks[blocks.indexOf(b) - 1];
      if (previous) focusBlock(previous.id,true);
    } else if (nextRow >= b.rows.length) {
      const next = blocks[blocks.indexOf(b) + 1];
      if (next) focusBlock(next.id); else leaveTable(b);
    } else if (nextCol >= 0 && nextCol < cols) {
      focusTableCell(b.id,nextRow,nextCol,e.key === 'ArrowLeft' || e.key === 'ArrowUp');
    }
    return;
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); syncBlocks(); leaveTable(b); return; }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const selection = typeof getSelection === 'function' ? getSelection() : null;
    if (selection?.rangeCount && !selection.isCollapsed) return;
    syncBlocks();
    if (b.rows.length === 1 && b.rows[0].every(text => !text)) { e.preventDefault(); tableAction(b,'remove-table'); return; }
    if (b.rows.length > 1 && b.rows[row].every(text => !text)) {
      e.preventDefault();
      b.rows.splice(row,1);
      if (b.cellAligns) { b.cellAligns.splice(row,1); cleanCellAligns(b); }
      const nextRow = e.key === 'Backspace' ? Math.max(0,row - 1) : Math.min(row,b.rows.length - 1);
      renderBlocks(); focusTableCell(b.id,nextRow,col,e.key === 'Backspace' && row > 0); changed();
    }
    return;
  }
  if (e.key !== 'Tab' && !(e.key === 'Enter' && !e.shiftKey)) return;
  e.preventDefault(); syncBlocks();
  let nextRow = row, nextCol = col;
  if (e.key === 'Enter') nextRow++;
  else { const index = row * cols + col + (e.shiftKey ? -1 : 1); if (index < 0) { const prev = blocks[blocks.indexOf(b) - 1]; if (prev) focusBlock(prev.id,true); return; } nextRow = Math.floor(index / cols); nextCol = index % cols; }
  if (nextRow >= b.rows.length) { b.rows.push(Array(cols).fill('')); if (b.cellAligns) b.cellAligns.push(Array(cols).fill(null)); renderBlocks(); changed(); }
  focusTableCell(b.id,nextRow,nextCol);
}
function selectionAtStart(el) {
  const selection = getSelection(); if (!selection.rangeCount || !selection.isCollapsed) return false;
  const range = document.createRange(); range.selectNodeContents(el); range.setEnd(selection.anchorNode, selection.anchorOffset);
  return range.toString().length === 0;
}
function selectionAtEnd(el) {
  const selection = getSelection(); if (!selection.rangeCount || !selection.isCollapsed) return false;
  const range = document.createRange(); range.selectNodeContents(el); range.setStart(selection.anchorNode, selection.anchorOffset);
  return range.toString().length === 0;
}
// Caret rect for line detection; collapsed ranges can lack rects (e.g. next to <br>).
function caretLineRect(sel) {
  const rect = [...sel.getRangeAt(0).getClientRects()].find(r => r.height);
  if (rect) return rect;
  const node = sel.anchorNode, offset = sel.anchorOffset, r = document.createRange();
  if (node.nodeType === 3 && node.length) {
    if (offset < node.length) { r.setStart(node, offset); r.setEnd(node, offset + 1); }
    else { r.setStart(node, offset - 1); r.setEnd(node, offset); }
    return r.getClientRects()[0] || null;
  }
  const child = node.childNodes?.[offset] || node.childNodes?.[offset - 1];
  if (child?.nodeType === 3 && child.length) {
    r.selectNodeContents(child); const rs = r.getClientRects();
    return (child === node.childNodes[offset] ? rs[0] : rs[rs.length - 1]) || null;
  }
  return child?.getBoundingClientRect ? child.getBoundingClientRect() : null;
}
// True when the caret sits on the first/last visual line of el (wrapped lines and <br> included).
function caretOnEdgeLine(el, edge) {
  if (edge === 'first' ? selectionAtStart(el) : selectionAtEnd(el)) return true;
  const caret = caretLineRect(getSelection());
  const all = document.createRange(); all.selectNodeContents(el);
  const rects = [...all.getClientRects()].filter(r => r.height);
  if (!caret || !rects.length) return true; // cannot measure: keep moving between cells
  const half = (caret.height || parseFloat(getComputedStyle(el).lineHeight) || 16) / 2;
  return edge === 'first'
    ? caret.top - Math.min(...rects.map(r => r.top)) < half
    : Math.max(...rects.map(r => r.bottom)) - caret.bottom < half;
}
function caretOnFirstLine(el) { return caretOnEdgeLine(el, 'first'); }
function caretOnLastLine(el) { return caretOnEdgeLine(el, 'last'); }
function splitBlock(b, el) {
  syncBlocks(); const idx = blocks.indexOf(b), s = getSelection();
  if (!s.rangeCount || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return;
  const r = s.getRangeAt(0); r.deleteContents();
  const tail = document.createRange(); tail.selectNodeContents(el); tail.setStart(r.startContainer, r.startOffset);
  const box = document.createElement('div'); box.append(tail.extractContents());
  b.text = Array.from(el.childNodes).map(domMarkdown).join('').replace(/\n$/, '');
  const nextType = ['bullet','number','todo'].includes(b.type) ? b.type : 'paragraph';
  const next = fresh({ type:nextType, text:Array.from(box.childNodes).map(domMarkdown).join('').replace(/\n$/, ''), checked:false, indent:b.indent || 0 });
  blocks.splice(idx + 1, 0, next); renderBlocks(); focusBlock(next.id); changed();
}
// Browsers keep a selection inside one editing host, and every block is its own
// editable element. While a selection spans several blocks (Select All or a drag
// across blocks) the blocks are made read-only so one selection can cover them;
// any other input restores editing first.
let allSelected = false, selectionLocked = false;
function setBlocksEditable(on) {
  $('editor').querySelectorAll('.content,.table-cell').forEach(el => el.setAttribute('contenteditable',on ? 'true' : 'false'));
}
function lockBlocks(whole) {
  if (!selectionLocked) { closePopups(); selectionLocked = true; setBlocksEditable(false); }
  allSelected = whole;
}
function selectAllBlocks() {
  const items = $('editor').querySelectorAll('.content,.table-cell');
  if (!items.length) return;
  lockBlocks(true);
  const range = document.createRange(), last = items[items.length - 1];
  range.setStart(items[0],0); range.setEnd(last,last.childNodes.length);
  const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
}
function selectTableCell() {
  if (selectionLocked) return false;
  const currentRange = tableSelectionRange();
  if (currentRange) {
    tableSelection = { id: currentRange.b.id, startRow: 0, startCol: 0, endRow: currentRange.b.rows.length - 1, endCol: currentRange.b.rows[0].length - 1 };
    renderTableSelection(); showTableToolbar();
    return true;
  }
  const node = getSelection()?.anchorNode, cell = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('.table-cell') || document.activeElement?.closest?.('.table-cell');
  if (!cell || !$('editor').contains(cell)) return false;
  const range = document.createRange(); range.selectNodeContents(cell);
  const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
  return true;
}
function leaveSelectAll(position) {
  if (!selectionLocked) return;
  const selection = getSelection(), saved = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  selectionLocked = false; allSelected = false; setBlocksEditable(true);
  selection.removeAllRanges();
  if (!position || !blocks.length) return;
  if (saved) {
    saved.collapse(position === 'start');
    const node = saved.startContainer, host = (node.nodeType === 1 ? node : node.parentElement)?.closest('.content,.table-cell');
    if (host) { host.focus(); selection.removeAllRanges(); selection.addRange(saved); return; }
  }
  focusBlock(position === 'start' ? blocks[0].id : blocks.at(-1).id,position !== 'start');
}
// Dragging out of the block where the press started takes over the selection,
// because the browser would keep it inside that one block.
let drag = null;
function caretAt(x, y) {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x,y);
  const position = document.caretPositionFromPoint?.(x,y);
  if (!position) return null;
  const range = document.createRange(); range.setStart(position.offsetNode,position.offset); range.collapse(true); return range;
}
$('editor').addEventListener('pointerdown',e=>{
  drag = null; tableDrag = null;
  if (e.button !== 0 || sourceMode || e.target.closest('.handle,input,button,select,.table-tools')) return;
  const cell = e.target.closest('td,th')?.querySelector('.table-cell');
  if (e.shiftKey && cell) {
    const id = cell.closest('.block')?.dataset.id;
    const anchor = tableSelection?.id === id ? {row:tableSelection.startRow,col:tableSelection.startCol} : (selectedTableCell?.id === id ? selectedTableCell : null);
    if (anchor) {
      e.preventDefault();
      tableSelection = { id, startRow: anchor.row, startCol: anchor.col, endRow: Number(cell.dataset.row), endCol: Number(cell.dataset.col) };
      document.activeElement?.blur?.();
      getSelection()?.removeAllRanges();
      renderTableSelection(); showTableToolbar();
      return;
    }
  }
  if (e.shiftKey) return;
  clearTableSelection();
  if (cell) {
    const blockEl = cell.closest('.block');
    tableDrag = { id: blockEl.dataset.id, blockEl, startRow: Number(cell.dataset.row), startCol: Number(cell.dataset.col), active: false };
  }
  const start = cell || e.target.closest('.content'), anchor = start && caretAt(e.clientX,e.clientY);
  if (anchor && start.contains(anchor.startContainer)) drag = {start,node:anchor.startContainer,offset:anchor.startOffset,active:false};
});
document.addEventListener('pointermove',e=>{
  if (tableDrag) {
    if (!(e.buttons & 1)) { tableDrag.blockEl?.classList.remove('selecting-cells'); tableDrag = null; return; }
    const hit = document.elementFromPoint(e.clientX,e.clientY);
    const overCell = hit?.closest('td,th')?.querySelector('.table-cell');
    const sameTable = overCell && overCell.closest('.block') === tableDrag.blockEl;
    if (!tableDrag.active) {
      if (sameTable) {
        const r = Number(overCell.dataset.row), c = Number(overCell.dataset.col);
        if (r !== tableDrag.startRow || c !== tableDrag.startCol) {
          tableDrag.active = true; drag = null; selectingText = false;
          $('selectionToolbar').hidden = true;
          tableDrag.blockEl.classList.toggle('selecting-cells',true);
          document.activeElement?.blur?.();
          getSelection()?.removeAllRanges();
          tableSelection = { id: tableDrag.id, startRow: tableDrag.startRow, startCol: tableDrag.startCol, endRow: r, endCol: c };
          renderTableSelection();
        }
        return;
      }
      if (!hit?.closest('.block') || hit.closest('.block') === tableDrag.blockEl) return;
      tableDrag = null;
    } else {
      e.preventDefault();
      getSelection()?.removeAllRanges();
      const target = sameTable ? overCell : nearestTableCell(tableDrag.blockEl, e.clientX, e.clientY);
      if (target) {
        const r = Number(target.dataset.row), c = Number(target.dataset.col);
        if (tableSelection && (tableSelection.endRow !== r || tableSelection.endCol !== c)) {
          tableSelection.endRow = r; tableSelection.endCol = c; renderTableSelection();
        }
      }
      return;
    }
  }
  if (!drag) return;
  if (!(e.buttons & 1)) { drag = null; return; }
  const over = document.elementFromPoint(e.clientX,e.clientY)?.closest('.content,.table-cell');
  if (!drag.active) {
    if (!over || over === drag.start) return;
    drag.active = true; selectingText = true; lockBlocks(false);
  }
  const focus = caretAt(e.clientX,e.clientY);
  if (focus && $('editor').contains(focus.startContainer)) getSelection().setBaseAndExtent(drag.node,drag.offset,focus.startContainer,focus.startOffset);
});
function finishTableDrag() {
  if (!tableDrag) return;
  const wasActive = tableDrag.active;
  tableDrag.blockEl?.classList.remove('selecting-cells');
  tableDrag = null;
  if (wasActive && tableSelection) {
    selectedTableCell = { id: tableSelection.id, row: tableSelection.startRow, col: tableSelection.startCol };
    showTableToolbar();
  }
}
document.addEventListener('pointerup',()=>{drag=null;finishTableDrag();});
document.addEventListener('pointercancel',()=>{drag=null;finishTableDrag();});
// Markdown (and plain length) of the part of one editable element kept on one side of the selection.
function keptPart(host, side, range, b) {
  const edge = side === 'head' ? range.startContainer : range.endContainer;
  if (!host.contains(edge)) return null;
  const part = document.createRange(); part.selectNodeContents(host);
  if (side === 'head') part.setEnd(range.startContainer,range.startOffset); else part.setStart(range.endContainer,range.endOffset);
  const fragment = part.cloneContents(), plain = fragment.textContent.length;
  if (b.type === 'code') return {md:fragment.textContent,plain};
  const box = document.createElement('div'); box.append(fragment);
  return {md:Array.from(box.childNodes).map(domMarkdown).join('').replace(/\n$/,''),plain};
}
// Markdown of a selection that spans blocks, so list markers, headings and other block
// types survive copying (the browser's plain text would drop the "1." prefixes).
function selectedMarkdown(range) {
  syncBlocks();
  const picked = [];
  for (const b of blocks) {
    const el = blockElement(b.id);
    if (!el || !range.intersectsNode(el)) continue;
    const host = el.querySelector('.content');
    if (!host) { picked.push(b); continue; }
    const part = document.createRange(); part.selectNodeContents(host);
    if (host.contains(range.startContainer)) part.setStart(range.startContainer,range.startOffset);
    if (host.contains(range.endContainer)) part.setEnd(range.endContainer,range.endOffset);
    const fragment = part.cloneContents(), box = document.createElement('div'); box.append(fragment);
    const text = b.type === 'code' ? box.textContent : Array.from(box.childNodes).map(domMarkdown).join('').replace(/\n$/,'');
    picked.push({...b,text});
  }
  return picked.length > 1 ? M.stringify(picked).replace(/\n$/,'') : null;
}
function copySelection(e) {
  const tableRange = tableSelectionRange();
  if (tableRange && !sourceMode) {
    syncBlocks();
    const lines = [];
    for (let r = tableRange.r1; r <= tableRange.r2; r++) {
      lines.push(tableRange.b.rows[r].slice(tableRange.c1, tableRange.c2 + 1).map(cell => String(cell || '').replace(/[\t\n]+/g, ' ')).join('\t'));
    }
    e.preventDefault(); e.clipboardData.setData('text/plain', lines.join('\n'));
    if (e.type === 'cut') clearSelectedTableCells();
    return;
  }
  if (!selectionLocked || sourceMode) return;
  const selection = getSelection(); if (!selection.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0), md = selectedMarkdown(range); if (!md) return;
  const html = document.createElement('div'); html.append(range.cloneContents());
  e.preventDefault(); e.clipboardData.setData('text/plain',md); e.clipboardData.setData('text/html',html.innerHTML);
}
document.addEventListener('copy',copySelection);
document.addEventListener('cut',copySelection);
function placeCaretAt(host, chars) {
  const walker = document.createTreeWalker(host,NodeFilter.SHOW_TEXT), range = document.createRange();
  let node, left = chars;
  range.selectNodeContents(host); range.collapse(false);
  while ((node = walker.nextNode())) {
    if (left <= node.length) { range.setStart(node,left); range.collapse(true); break; }
    left -= node.length;
  }
  host.focus();
  const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
}
// Delete a selection that spans blocks: the first block keeps what precedes it, the last keeps what
// follows it (merged into the first when both are text), and blocks in between are removed.
function deleteSelectedBlocks() {
  const selection = getSelection();
  if (!selection.rangeCount || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0).cloneRange();
  syncBlocks(); recordHistory();
  const next = []; let merge = null, caret = null, gap = null;
  for (const b of blocks) {
    const el = blockElement(b.id);
    if (!el || !range.intersectsNode(el)) { next.push(b); continue; }
    if (gap === null) gap = next.length;
    if (b.type === 'table') {
      let kept = false;
      for (const cell of el.querySelectorAll('.table-cell')) {
        if (!range.intersectsNode(cell)) { kept = true; continue; }
        const head = keptPart(cell,'head',range,b), tail = keptPart(cell,'tail',range,b);
        const row = Number(cell.dataset.row), col = Number(cell.dataset.col);
        b.rows[row][col] = (head?.md || '') + (tail?.md || '');
        if (head || tail) { kept = true; if (head && !caret) caret = {id:b.id,row,col,chars:head.plain}; }
        if (head) merge = null;
      }
      if (kept) next.push(b);
    } else if (b.type !== 'image' && b.type !== 'divider') {
      const host = el.querySelector('.content'), head = keptPart(host,'head',range,b), tail = keptPart(host,'tail',range,b);
      if (head && tail) { b.text = head.md + tail.md; next.push(b); caret = {id:b.id,chars:head.plain}; }
      else if (head) { b.text = head.md; next.push(b); caret = {id:b.id,chars:head.plain}; merge = b.type === 'code' ? null : b; }
      else if (tail && merge && b.type !== 'code') merge.text += tail.md;
      else if (tail) { b.text = tail.md; next.push(b); if (!caret) caret = {id:b.id,chars:0}; }
    }
  }
  if (!next.length) next.push(fresh({type:'paragraph',text:''}));
  if (!caret) { const at = next[Math.min(gap ?? 0,next.length - 1)]; caret = {id:at.id,chars:0}; }
  blocks = next; renderBlocks();
  const row = blockElement(caret.id);
  const host = caret.row === undefined ? editable(caret.id) : row?.querySelector(`.table-cell[data-row="${caret.row}"][data-col="${caret.col}"]`);
  if (host) placeCaretAt(host,caret.chars); else focusBlock(caret.id);
  changed(); return true;
}
function clearDocument() {
  syncBlocks(); recordHistory();
  blocks = [fresh({type:'paragraph',text:''})];
  renderBlocks(); focusBlock(blocks[0].id); changed();
}
function removeSelection() { if (allSelected) clearDocument(); else if (!deleteSelectedBlocks()) leaveSelectAll(); }
function selectAllKeydown(e) {
  const command = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  if (['control','shift','alt','meta'].includes(key)) return;
  if (command) {
    if (key === 'x') { e.preventDefault(); document.execCommand('copy'); removeSelection(); }
    // Pasting replaces the selection, like typing: delete it, then the paste lands at the caret.
    else if (key === 'v') removeSelection();
    return;
  }
  if (key === 'backspace' || key === 'delete' || key === 'enter') { e.preventDefault(); removeSelection(); return; }
  // Typing replaces the selection: delete it, then the keystroke lands in the focused block.
  if (e.key.length === 1 || key === 'process') { removeSelection(); return; }
  if (key === 'escape' || key.startsWith('arrow') || ['home','end','pageup','pagedown'].includes(key)) e.preventDefault();
  leaveSelectAll(['arrowup','arrowleft','home','pageup'].includes(key) ? 'start' : 'end');
}
document.addEventListener('pointerdown',e=>{if(selectionLocked&&!e.target.closest('.popup,.format-tools'))leaveSelectAll();},true);
function undo(redo = false) {
  const next = historyIndex + (redo ? 1 : -1);
  if (next < 0 || next >= history.length) return;
  historyIndex = next; const snap = history[next];
  blocks = JSON.parse(JSON.stringify(snap.blocks));
  renderBlocks(); focusBlock(blocks.at(-1).id, true); dirty=true; generation++; scheduleSave(); lastHistoryKind='';
}
$('editor').addEventListener('input', e => {
  const el = e.target.closest('.content,.table-cell');
  if (!el && !e.target.matches('.code-language')) return;
  syncBlocks(); changed('typing');
  updateSlashMenu(e.target);
});
$('editor').addEventListener('compositionend', e => {
  syncBlocks(); changed('typing'); updateSlashMenu(e.target);
  const id = pendingSlashEnter; pendingSlashEnter = null;
  if (id) setTimeout(() => {
    // Let the IME finish its final input event before replacing the editable block.
    if (menuFromSlash && menuBlock === id && !$('blockMenu').hidden && menuMatches[menuIndex]) convertBlock(menuMatches[menuIndex][0]);
  },0);
});
$('editor').addEventListener('keydown', e => {
  const row = e.target.closest('.block'); if (!row) return;
  if (e.isComposing || e.keyCode === 229) {
    if ((e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') && menuFromSlash && menuBlock === row.dataset.id && !$('blockMenu').hidden) pendingSlashEnter = menuBlock;
    return;
  }
  const b = blocks.find(b => b.id === row.dataset.id), el = e.target.closest('.content');
  const cell = e.target.closest('.table-cell');
  if (cell) { tableKeydown(e,b,cell); return; }
  if (menuBlock === b.id && !$('blockMenu').hidden) {
    if (e.key === 'Escape') { e.preventDefault(); closePopups(); return; }
    if (['ArrowDown','ArrowUp'].includes(e.key)) { e.preventDefault(); menuIndex = (menuIndex + (e.key === 'ArrowDown' ? 1 : -1) + menuMatches.length) % Math.max(menuMatches.length,1); menuOptions(menuFromSlash ? (el?.textContent.slice(1) || '') : ''); $('blockOptions').querySelector('.active')?.scrollIntoView({ block:'nearest' }); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (menuMatches[menuIndex]) convertBlock(menuMatches[menuIndex][0]); return; }
  }
  if (!el) {
    if (b.type === 'divider' && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); blocks.splice(blocks.indexOf(b),1); if (!blocks.length) blocks.push(fresh({type:'paragraph',text:''})); renderBlocks(); focusBlock(blocks[0].id); changed(); }
    else if (b.type === 'image') {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeImage(b.id); }
      else if (e.target === row && e.key === 'Enter') { e.preventDefault(); const next = fresh({type:'paragraph',text:''}); blocks.splice(blocks.indexOf(b) + 1,0,next); renderBlocks(); focusBlock(next.id); changed(); }
      else if (e.target === row && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { const neighbor = blocks[blocks.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1)]; if (neighbor) { e.preventDefault(); focusBlock(neighbor.id,e.key === 'ArrowUp'); } }
    }
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault(); syncBlocks();
    if (['bullet','number','todo'].includes(b.type)) { b.indent = Math.max(0,Math.min(6,(b.indent || 0) + (e.shiftKey ? -1 : 1))); renderBlocks(); focusBlock(b.id,true); changed(); }
    else if (b.type === 'code') document.execCommand('insertText', false, '  ');
    return;
  }
  if (e.key === ' ' && b.type === 'paragraph') {
    const shortcuts = { '#':'h1', '##':'h2', '###':'h3', '-':'bullet', '*':'bullet', '1.':'number', '[]':'todo', '[ ]':'todo', '- [ ]':'todo', '>':'quote', '```':'code', '---':'divider' };
    if (shortcuts[el.textContent] && selectionAtEnd(el)) { e.preventDefault(); const type = shortcuts[el.textContent]; menuBlock = b.id; menuFromSlash = false; b.text = ''; el.textContent = ''; convertBlock(type); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey && b.type !== 'code') {
    e.preventDefault();
    if (['bullet','number','todo','quote'].includes(b.type) && !el.textContent.trim()) { syncBlocks(); b.type = 'paragraph'; b.checked = false; b.indent = 0; renderBlocks(); focusBlock(b.id); changed(); }
    else splitBlock(b,el);
    return;
  }
  if (e.key === 'Enter' && b.type === 'code') {
    e.preventDefault();
    if (e.ctrlKey) { syncBlocks(); const next = fresh({type:'paragraph',text:''}); blocks.splice(blocks.indexOf(b)+1,0,next); renderBlocks(); focusBlock(next.id); changed(); }
    else document.execCommand('insertText',false,'\n');
    return;
  }
  if (e.key === 'Backspace' && selectionAtStart(el)) {
    if (b.type !== 'paragraph') { e.preventDefault(); syncBlocks(); b.type = 'paragraph'; b.indent = 0; b.checked = false; renderBlocks(); focusBlock(b.id); changed(); return; }
    const idx = blocks.indexOf(b); if (idx > 0) {
      e.preventDefault(); syncBlocks(); const previous = blocks[idx-1];
      if (previous.type === 'divider') { blocks.splice(idx-1,1); renderBlocks(); focusBlock(b.id); }
      else if (previous.type === 'image') { focusBlock(previous.id); return; }
      else if (previous.type === 'table') { if (!b.text) { blocks.splice(idx,1); renderBlocks(); changed(); } focusBlock(previous.id,true); return; }
      else { previous.text += b.text; blocks.splice(idx,1); renderBlocks(); focusBlock(previous.id,true); }
      changed(); return;
    }
  }
  if (e.key === 'ArrowUp' && selectionAtStart(el)) { const prev = blocks[blocks.indexOf(b)-1]; if (prev) { e.preventDefault(); focusBlock(prev.id,true); } }
  if (e.key === 'ArrowDown' && selectionAtEnd(el)) { const next = blocks[blocks.indexOf(b)+1]; if (next) { e.preventDefault(); focusBlock(next.id); } }
});
const MAX_IMAGE = 20 * 1024 * 1024;
function clipboardImage(data) {
  for (const item of data?.items || []) if (item.kind === 'file' && /^image\/(png|jpe?g|gif|webp|bmp)$/.test(item.type)) return item.getAsFile();
  return null;
}
function readBase64(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}
async function pasteImage(file, blockId) {
  if (!active || sourceMode) return;
  if (file.size > MAX_IMAGE) { toast('이미지는 20MB까지 붙여넣을 수 있어요.'); return; }
  if (!hasFile()) {
    toast('이미지를 저장할 위치가 필요해서 문서를 먼저 저장합니다.');
    if (!await fileOperation(saveAs)) return;
  }
  const id = active.id, data = await readBase64(file);
  const saved = await api(`/api/documents/${id}/images`,'POST',{data});
  if (active?.id !== id) return;
  syncBlocks();
  const target = blocks.find(b => b.id === blockId) || blocks.at(-1), image = fresh({type:'image',text:'',alt:'이미지',src:saved.src});
  const index = blocks.indexOf(target);
  if (target.type === 'paragraph' && !target.text) blocks.splice(index,1,image); else blocks.splice(index + 1,0,image);
  let next = blocks[blocks.indexOf(image) + 1];
  if (next?.type !== 'paragraph') { next = fresh({type:'paragraph',text:''}); blocks.splice(blocks.indexOf(image) + 1,0,next); }
  renderBlocks(); focusBlock(next.id); changed();
}
function removeImage(id) {
  syncBlocks(); recordHistory();
  const index = blocks.findIndex(b => b.id === id); if (index < 0) return;
  blocks.splice(index,1);
  if (!blocks.length) blocks.push(fresh({type:'paragraph',text:''}));
  renderBlocks(); focusBlock(blocks[Math.min(index,blocks.length - 1)].id); changed();
  toast('이미지를 문서에서 삭제했습니다. Ctrl+Z로 되돌릴 수 있어요.');
}
$('editor').addEventListener('error', e => {
  if (e.target.tagName !== 'IMG') return;
  e.target.hidden = true; e.target.parentElement.querySelector('.image-missing').hidden = false;
}, true);
$('editor').addEventListener('paste', e => {
  const image = clipboardImage(e.clipboardData);
  if (image && !e.clipboardData.getData('text/plain')) {
    e.preventDefault(); const blockId = e.target.closest('.block')?.dataset.id;
    safe(() => pasteImage(image,blockId))(); return;
  }
  const el = e.target.closest('.content,.table-cell'); if (!el) return;
  e.preventDefault(); const text = e.clipboardData.getData('text/plain'); const b = blocks.find(b => b.id === el.closest('.block').dataset.id);
  if (b.type === 'table') {
    if (!text.includes('\t')) { document.execCommand('insertText',false,text); return; }
    syncBlocks(); const r = Number(el.dataset.row), c = Number(el.dataset.col), matrix = text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(line => line.split('\t'));
    const cols = Math.max(b.rows[0].length, c + Math.max(...matrix.map(row => row.length)));
    while (b.rows.length < r + matrix.length) { b.rows.push(Array(cols).fill('')); if (b.cellAligns) b.cellAligns.push(Array(cols).fill(null)); }
    b.rows.forEach(row => { while (row.length < cols) row.push(''); });
    if (b.cellAligns) b.cellAligns.forEach(row => { while (row.length < cols) row.push(null); });
    while (b.aligns.length < cols) b.aligns.push(null);
    matrix.forEach((row,ri) => row.forEach((text,ci) => b.rows[r + ri][c + ci] = text));
    renderBlocks(); focusTableCell(b.id,r,c); changed(); return;
  }
  if (b.type === 'code' || !text.includes('\n')) { document.execCommand('insertText',false,text); return; }
  syncBlocks(); const s = getSelection(); if (!s.rangeCount || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return;
  const range = s.getRangeAt(0); range.deleteContents();
  const tail = document.createRange(); tail.selectNodeContents(el); tail.setStart(range.startContainer,range.startOffset);
  const box = document.createElement('div'); box.append(tail.extractContents());
  const prefix = Array.from(el.childNodes).map(domMarkdown).join(''), suffix = Array.from(box.childNodes).map(domMarkdown).join('');
  const pasted = fromMarkdown(text);
  // Pasting plain lines into a list item keeps that item's type instead of turning it into a paragraph.
  if (pasted[0].type === 'paragraph' && ['bullet','number','todo'].includes(b.type)) Object.assign(pasted[0],{type:b.type,indent:b.indent || 0,checked:!!b.checked});
  pasted[0].text = prefix + pasted[0].text; pasted.at(-1).text += suffix;
  const idx = blocks.indexOf(b); blocks.splice(idx,1,...pasted); renderBlocks(); focusBlock(pasted.at(-1).id,true); changed();
});
$('editor').addEventListener('click', e => {
  const row = e.target.closest('.block'); if (!row) return;
  const action = e.target.closest('[data-table-action]')?.dataset.tableAction;
  if (action) { const b = blocks.find(b => b.id === row.dataset.id); tableAction(b,action); return; }
  if (e.target.closest('[data-image-action]')) { removeImage(row.dataset.id); return; }
  if (e.target.closest('.handle')) showBlockMenu(row.dataset.id);
  if (e.target.matches('input[type=checkbox]')) { const b = blocks.find(b => b.id === row.dataset.id); b.checked = e.target.checked; row.classList.toggle('done',b.checked); changed(); }
  const link = e.target.closest('a'); if (link && !(e.ctrlKey || e.metaKey)) e.preventDefault();
});
$('editor').addEventListener('focusin',e=>{const cell=e.target.closest('.table-cell');if(cell){selectedTableCell={id:cell.closest('.block').dataset.id,row:Number(cell.dataset.row),col:Number(cell.dataset.col)};updateTableAlignButtons(blocks.find(b=>b.id===selectedTableCell.id));}});
$('editor').addEventListener('mousedown',e=>{if(e.target.closest('[data-table-action]'))e.preventDefault();});
$('editor').addEventListener('dragstart', e => { if (!e.target.closest('.handle')) { e.preventDefault(); return; } syncBlocks(); dragged = e.target.closest('.block').dataset.id; e.dataTransfer.setData('text/plain',dragged); e.dataTransfer.effectAllowed = 'move'; blockElement(dragged).classList.add('dragging'); });
$('editor').addEventListener('dragover', e => { if (!dragged) return; e.preventDefault(); document.querySelectorAll('.drag-over').forEach(el=>el.classList.remove('drag-over')); e.target.closest('.block')?.classList.add('drag-over'); });
$('editor').addEventListener('drop', e => { if (!dragged) return; e.preventDefault(); const target = e.target.closest('.block'); if (target && target.dataset.id !== dragged) { const b = blocks.find(b=>b.id===dragged); blocks.splice(blocks.indexOf(b),1); blocks.splice(blocks.findIndex(b=>b.id===target.dataset.id),0,b); renderBlocks(); changed(); } dragged = null; document.querySelectorAll('.drag-over,.dragging').forEach(el=>el.classList.remove('drag-over','dragging')); });
$('editor').addEventListener('dragend', () => { dragged = null; document.querySelectorAll('.drag-over,.dragging').forEach(el=>el.classList.remove('drag-over','dragging')); });
$('blockOptions').addEventListener('mousedown',e=>e.preventDefault());
$('blockOptions').addEventListener('click',e=>{const button=e.target.closest('[data-type]');if(button)convertBlock(button.dataset.type);});
$('source').addEventListener('input',()=>changed('typing'));
$('source').addEventListener('keydown',e=>{if(e.key==='Tab'){e.preventDefault();$('source').setRangeText('  ',$('source').selectionStart,$('source').selectionEnd,'end');changed();}});
$('sourceToggle').addEventListener('click',safe(async()=>{
  if(!active)return;closePopups();clearTableSelection();if(hasFile())await flush();
  if(sourceMode){blocks=fromMarkdown($('source').value);sourceMode=false;renderBlocks();lastSavedBlockMarkdown=M.stringify(fromMarkdown(lastSavedMarkdown));history=[snapshot()];historyIndex=0;}
  else{const content=markdown();$('source').value=content===lastSavedBlockMarkdown?lastSavedMarkdown:content;sourceMode=true;}
  $('source').hidden=!sourceMode;$('editor').hidden=sourceMode;
  $('sourceToggle').innerHTML=icon(sourceMode?'sidebar':'code')+`<span>${sourceMode?'블록으로 편집':'마크다운 보기'}</span>`;
}));
document.querySelectorAll('[data-format]').forEach(button=>{
  button.addEventListener('mousedown',e=>e.preventDefault());
  button.addEventListener('click',()=>applyRichFormat(button.dataset.format));
});
function rememberSelection() {
  const selection = getSelection();
  if (sourceMode || !selection?.rangeCount || !$('editor').contains(selection.anchorNode) || !$('editor').contains(selection.focusNode)) return false;
  const start = selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement;
  const end = selection.focusNode.nodeType === 1 ? selection.focusNode : selection.focusNode.parentElement;
  if (!start.closest('.content,.table-cell') || !end.closest('.content,.table-cell') || start.closest('.code') || end.closest('.code')) { lastSelection = null; return false; }
  lastSelection = selection.getRangeAt(0).cloneRange(); return true;
}
function restoreSelection() {
  rememberSelection();
  if (!lastSelection || !$('editor').contains(lastSelection.startContainer) || !$('editor').contains(lastSelection.endContainer) || sourceMode) { toast('서식을 적용할 글을 먼저 선택해주세요.'); return false; }
  const selection = getSelection(); selection.removeAllRanges(); selection.addRange(lastSelection); return true;
}
function applyRichFormat(command, value) {
  if (selectionLocked) { toast('여러 블록을 선택한 상태에서는 형광펜만 적용할 수 있어요. 글을 클릭해 선택을 풀고 사용해주세요.'); return; }
  if (!restoreSelection()) return;
  document.execCommand(command,false,value); rememberSelection(); syncBlocks(); changed();
}
const HIGHLIGHT_COLORS = [['노랑','#d8cfad'],['주황','#dcc3af'],['초록','#bdcdbb'],['파랑','#becbd6'],['보라','#ccc3d6'],['분홍','#d6bfc6'],['회색','#c9cbc7']];
function highlightButtons(compact = false) {
  return HIGHLIGHT_COLORS.map(([name,color]) => `<button type="button" data-highlight="${color}" aria-label="강조색 ${name}" title="${name}"><span class="highlight-swatch" style="background-color:${color}"></span>${compact ? '' : name}</button>`).join('') + `<button type="button" data-highlight="none" class="clear-highlight" aria-label="강조색 없음" title="강조색 없음"><span class="highlight-swatch no-highlight">×</span>${compact ? '' : '없음'}</button>`;
}
$('highlightOptions').innerHTML = highlightButtons();
$('selectionToolbar').innerHTML = '<span class="selection-caption">강조색</span>' + highlightButtons(true);
$('tableToolbar').innerHTML = '<span class="selection-caption">정렬</span>' + [['left','왼쪽 정렬','alignLeft'],['center','가운데 정렬','alignCenter'],['right','오른쪽 정렬','alignRight']].map(([align,label,name]) => `<button type="button" data-table-align="${align}" aria-label="${label}" title="${label}">${icon(name)}</button>`).join('');
function showSelectionToolbar() {
  const toolbar = $('selectionToolbar');
  if (selectingText || !active || sourceMode || !rememberSelection() || !lastSelection || lastSelection.collapsed || !lastSelection.toString().trim() || document.querySelector('dialog[open]') || ['highlightMenu','blockMenu','fileMenu'].some(id => !$(id).hidden)) { toolbar.hidden = true; return; }
  const rect = lastSelection.getBoundingClientRect(), viewport = $('documentScroll').getBoundingClientRect();
  if (!rect.width || rect.bottom <= viewport.top || rect.top >= viewport.bottom) { toolbar.hidden = true; return; }
  toolbar.hidden = false;
  toolbar.style.left = Math.max(8,Math.min(rect.left + rect.width / 2 - toolbar.offsetWidth / 2,innerWidth - toolbar.offsetWidth - 8)) + 'px';
  const above = rect.top - toolbar.offsetHeight - 8;
  const top = above >= Math.max(8,viewport.top + 4) ? above : rect.bottom + 8;
  toolbar.style.top = Math.max(8,Math.min(top,innerHeight - toolbar.offsetHeight - 8)) + 'px';
}
// Split inline ancestors at each boundary so changing a few letters never
// changes the highlight of neighboring letters or removes their other styles.
function splitHighlightBoundary(marker, root) {
  while (marker.parentNode !== root) {
    const parent = marker.parentNode, tail = parent.cloneNode(false);
    while (marker.nextSibling) tail.append(marker.nextSibling);
    parent.after(marker);
    if (tail.hasChildNodes()) marker.after(tail);
    if (!parent.hasChildNodes()) parent.remove();
  }
}
function clearFragmentHighlight(fragment) {
  for (const element of fragment.querySelectorAll('*')) {
    element.style.removeProperty('background-color');
    if (element.tagName === 'MARK') element.replaceWith(...element.childNodes);
  }
}
function applyHighlight(value) {
  if (!restoreSelection() || lastSelection.collapsed || !lastSelection.toString().trim()) { toast('강조할 글자를 드래그해서 선택해주세요.'); return; }
  const color = value === 'none' ? null : HIGHLIGHT_COLORS.find(([,hex]) => hex === value)?.[1];
  if (value !== 'none' && !color) return;
  const range = lastSelection.cloneRange();
  const parts = Array.from($('editor').querySelectorAll('.content,.table-cell')).filter(el => !el.closest('.code') && range.intersectsNode(el)).map(el => {
    const part = document.createRange(); part.selectNodeContents(el);
    if (el.contains(range.startContainer)) part.setStart(range.startContainer,range.startOffset);
    if (el.contains(range.endContainer)) part.setEnd(range.endContainer,range.endOffset);
    return {el,range:part};
  }).filter(part => !part.range.collapsed && part.range.toString());
  const selected = [];
  for (const part of parts) {
    const start = document.createComment('highlight-start'), end = document.createComment('highlight-end');
    const endRange = part.range.cloneRange(); endRange.collapse(false); endRange.insertNode(end);
    const startRange = part.range.cloneRange(); startRange.collapse(true); startRange.insertNode(start);
    splitHighlightBoundary(end,part.el); splitHighlightBoundary(start,part.el);
    const middle = document.createRange(); middle.setStartAfter(start); middle.setEndBefore(end);
    const fragment = middle.extractContents(); clearFragmentHighlight(fragment);
    if (color) { const mark = document.createElement('mark'); mark.style.backgroundColor = color; mark.append(fragment); end.before(mark); }
    else end.before(fragment);
    const result = document.createRange(); result.setStartAfter(start); result.setEndBefore(end);
    start.remove(); end.remove(); part.el.normalize(); selected.push(result);
  }
  if (!selected.length) return;
  const result = document.createRange();
  result.setStart(selected[0].startContainer,selected[0].startOffset);
  result.setEnd(selected.at(-1).endContainer,selected.at(-1).endOffset);
  const selection = getSelection(); selection.removeAllRanges(); selection.addRange(result); lastSelection = result.cloneRange();
  $('highlightButton').style.setProperty('--chosen-highlight',color || 'transparent');
  closePopups(); syncBlocks(); changed('highlight');
}
document.addEventListener('selectionchange',showSelectionToolbar);
$('editor').addEventListener('pointerdown',e=>{if(e.target.closest('.content,.table-cell')){selectingText=true;$('selectionToolbar').hidden=true;}});
document.addEventListener('pointerup',()=>{selectingText=false;showSelectionToolbar();});
$('documentScroll').addEventListener('scroll',()=>{$('selectionToolbar').hidden=true;if(tableSelection)showTableToolbar();});
window.addEventListener('resize',()=>{$('selectionToolbar').hidden=true;if(tableSelection)showTableToolbar();});
$('tableToolbar').addEventListener('mousedown',e=>e.preventDefault());
$('tableToolbar').onclick=e=>{
  const button=e.target.closest('[data-table-align]');
  const range=button && tableSelectionRange();
  if(range) alignTableSelection(range.b,button.dataset.tableAlign);
};
$('highlightButton').addEventListener('mousedown',e=>{e.preventDefault();rememberSelection();});
$('highlightButton').onclick=()=>{
  const wasHidden = $('highlightMenu').hidden;
  if (!restoreSelection() || lastSelection.collapsed) { toast('강조할 글자를 드래그해서 선택해주세요.'); return; }
  closePopups(); if (!wasHidden) return;
  const rect = $('highlightButton').getBoundingClientRect(), menu = $('highlightMenu'); menu.hidden = false;
  menu.style.left = Math.max(8,Math.min(rect.left,innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8,Math.min(rect.bottom + 6,innerHeight - menu.offsetHeight - 8)) + 'px';
};
for (const id of ['highlightMenu','selectionToolbar']) {
  $(id).addEventListener('mousedown',e=>e.preventDefault());
  $(id).onclick=e=>{const button=e.target.closest('[data-highlight]');if(button)applyHighlight(button.dataset.highlight);};
}

$('newFile').onclick=safe(()=>fileOperation(newDocument));
$('openFile').onclick=safe(()=>fileOperation(openDocument));
$('saveFile').onclick=safe(()=>fileOperation(save));
$('saveAsButton').onclick=safe(()=>fileOperation(saveAs));
$('exportPdfButton').onclick=safe(()=>fileOperation(exportPdf));
$('moreButton').onclick=e=>{e.stopPropagation();const was=$('fileMenu').hidden;closePopups();$('fileMenu').hidden=!was;};
function leaveChoice(choice) { const resolve=leaveResolver;leaveResolver=null;$('unsavedDialog').close();resolve?.(choice); }
$('cancelLeave').onclick=()=>leaveChoice('cancel');
$('discardLeave').onclick=()=>leaveChoice('discard');
$('saveLeave').onclick=()=>leaveChoice('save');
$('unsavedDialog').addEventListener('cancel',e=>{e.preventDefault();leaveChoice('cancel');});
const FONT_SIZES = [10,11,12,14,16,18,20,22,24,28,32,36];
let appFontSize = 14;
function setFontSize(value, persist = true) {
  const requested = Number(value), size = FONT_SIZES.includes(requested) ? requested : 14;
  appFontSize = size;
  document.documentElement.style.setProperty('--editor-font-size',size+'px');
  $('fontSize').value = String(size);
  if (persist) {
    try { localStorage.setItem('leafnote.fontSize',String(size)); } catch {}
    window.chrome?.webview?.postMessage('leafnote-font-size:'+size);
  }
}
let savedFontSize = 14;
try { savedFontSize = localStorage.getItem('leafnote.fontSize') || 14; } catch {}
setFontSize(savedFontSize,false);
$('fontSize').addEventListener('change',e=>{closePopups();setFontSize(e.target.value);});
window.addEventListener('storage',e=>{if(e.key==='leafnote.fontSize')setFontSize(e.newValue,false);});
function setTheme(dark){document.documentElement.dataset.theme=dark?'dark':'light';document.body.classList.toggle('dark',dark);$('themeButton').innerHTML=icon(dark?'sun':'moon')+(dark?'라이트 모드':'다크 모드');localStorage.setItem('leafnote.dark',dark?'1':'0');window.chrome?.webview?.postMessage(dark?'leafnote-theme:dark':'leafnote-theme:light');}
setTheme(localStorage.getItem('leafnote.dark')==='1');$('themeButton').onclick=()=>setTheme(!document.body.classList.contains('dark'));
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('#editor,.format-tools,.popup'))lastSelection=null;
  const keepTableSelection = e.target.closest('#tableToolbar,.table-tools') || (e.shiftKey && e.target.closest('td,th'));
  if(!keepTableSelection) clearTableSelection();
  if(!e.target.closest('.popup')&&!e.target.closest('.handle')&&!e.target.closest('#moreButton')&&!e.target.closest('#highlightButton')) {
    const keepToolbar = keepTableSelection && !$('tableToolbar').hidden;
    closePopups();
    if (keepToolbar) $('tableToolbar').hidden = false;
  }
});
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  const command=e.ctrlKey||e.metaKey;
  if(tableSelection && !sourceMode && !document.querySelector('dialog[open]')) {
    if(e.key==='Escape') { e.preventDefault(); const {id,startRow,startCol}=tableSelection; clearTableSelection(); focusTableCell(id,startRow,startCol); return; }
    if((e.key==='Backspace'||e.key==='Delete') && !command && !e.shiftKey && !e.altKey) { e.preventDefault(); clearSelectedTableCells(); return; }
  }
  if(selectionLocked&&!(command&&e.key.toLowerCase()==='a'))selectAllKeydown(e);
  if(command&&e.key.toLowerCase()==='u'&&!sourceMode&&$('editor').contains(getSelection()?.anchorNode)){e.preventDefault();applyRichFormat('underline');}
  if(command&&e.key.toLowerCase()==='s'){e.preventDefault();safe(()=>fileOperation(e.shiftKey?saveAs:save))();}
  if(command&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='a'&&active&&!sourceMode&&!document.activeElement?.matches('input,textarea,select')&&!document.querySelector('dialog[open]')){e.preventDefault();if(!selectTableCell())selectAllBlocks();}
  if(command&&e.shiftKey&&e.key.toLowerCase()==='e'){e.preventDefault();safe(()=>fileOperation(exportPdf))();}
  if(command&&e.key.toLowerCase()==='o'){e.preventDefault();safe(()=>fileOperation(openDocument))();}
  if(command&&e.key.toLowerCase()==='n'){e.preventDefault();safe(()=>fileOperation(newDocument))();}
  if(command&&e.key.toLowerCase()==='z'&&!sourceMode&&active&&!document.querySelector('dialog[open]')){e.preventDefault();syncBlocks();undo(e.shiftKey);}
  if(e.key==='Escape')closePopups();
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
if (window.chrome?.webview) {
  window.chrome.webview.addEventListener('message',async event=>{
    if (typeof event.data==='string' && event.data.startsWith('leafnote-font-size:')) {
      const size=Number(event.data.slice('leafnote-font-size:'.length));
      if(FONT_SIZES.includes(size)) {
        try { localStorage.setItem('leafnote.fontSize',String(size)); } catch {}
        setFontSize(size,false);
      }
      return;
    }
    if (event.data!=='leafnote-close') return;
    let canClose=false;
    try { canClose=await confirmLeaving(); } catch(err) { toast(err.message); }
    if(canClose) { clearTimeout(saveTimer);dirty=false; }
    window.chrome.webview.postMessage(canClose?'leafnote-close-ok':'leafnote-close-cancel');
  });
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&dirty&&!fileBusy)flush().catch(()=>{});});
window.addEventListener('online',()=>{if(dirty&&!fileBusy)flush().catch(()=>{});});
safe(async()=>{
  try {
  const data=await api('/api/bootstrap'); token=data.token;
  if(data.saveMode!=='inplace') {
    $('loading').textContent='이전 저장 방식의 Leafnote가 실행 중입니다. 문서를 모두 저장한 뒤 Leafnote 폴더의 stop.cmd를 실행하고 파일을 다시 열어주세요.';
    setStatus('재시작 필요',true);throw Error($('loading').textContent);
  }
  const requested=new URLSearchParams(location.search).get('document');
  if(requested) { try { installDocument(await api('/api/documents/'+encodeURIComponent(requested))); } catch(err) { blankDocument();toast(err.message); } }
  else blankDocument();
  // The native window stays hidden until the document is installed. Animation
  // frames are suspended while hidden, so readiness must not depend on them.
  window.chrome?.webview?.postMessage('leafnote-ready');
  } catch(err) {
    window.chrome?.webview?.postMessage('leafnote-open-error:'+err.message);throw err;
  }
})().catch(()=>{});
