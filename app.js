'use strict';

const KEY = 'matjari_data_v1';
const $ = id => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
const money = n => round(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const emptyData = () => ({ version: 1, categories: [], products: [], sales: [], cart: [] });

/* ---------- التخزين ---------- */
const isText = v => typeof v === 'string' && v !== '';
const isNum = v => Number.isFinite(v) && v >= 0;

function isValid(d) {
  return !!d && d.version === 1 &&
    ['categories', 'products', 'sales', 'cart'].every(k => Array.isArray(d[k])) &&
    d.categories.every(c => c && isText(c.id) && isText(c.name)) &&
    d.products.every(p => p && isText(p.id) && isText(p.catId) && isText(p.name) && isNum(p.price)) &&
    d.sales.every(s => s && isText(s.id) && isNum(s.time) && isNum(s.total) && Array.isArray(s.items) &&
      s.items.every(i => i && isText(i.name) && isNum(i.price) && isNum(i.qty))) &&
    d.cart.every(i => i && isText(i.id) && isNum(i.qty));
}

let corrupted = false;
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    if (!raw) return emptyData();
    const d = JSON.parse(raw);
    if (isValid(d)) return d;
  } catch (e) { /* تتم المعالجة أدناه */ }
  corrupted = true;
  // نحتفظ بنسخة من البيانات التالفة قبل أي كتابة فوقها
  try { if (raw) localStorage.setItem(KEY + '_corrupted_' + Date.now(), raw); } catch (e) {}
  return emptyData();
}

let data = load();

/* تطبيق التغيير ثم حفظه؛ وعند فشل الحفظ نتراجع عنه */
function commit(change) {
  const before = JSON.stringify(data);
  change();
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    data = JSON.parse(before);
    toast('تعذر الحفظ! قد تكون ذاكرة التخزين ممتلئة. صدّر نسخة احتياطية.');
    return false;
  } finally {
    render();
  }
}

/* ---------- أدوات ---------- */
function h(tag, props, ...children) {
  const el = Object.assign(document.createElement(tag), props || {});
  el.append(...children.filter(c => c != null));
  return el;
}
const button = (text, className, onclick) => h('button', { type: 'button', className, textContent: text, onclick });
const empty = text => h('p', { className: 'empty', textContent: text });

// تحويل الأرقام العربية والفارسية والفواصل إلى صيغة رقمية
function parseNum(value) {
  const s = String(value).trim()
    .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660)
    .replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0)
    .replace(/[٬\s]/g, '')
    .replace(/[٫،]/g, '.')
    .replace(/,(?=\d{3}(\D|$))/g, '')
    .replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

// توحيد الحروف لتسهيل البحث
const normalize = s => s.toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).trim();

function matches(product, query) {
  const name = normalize(product.name);
  return normalize(query).split(/\s+/).every(word => name.includes(word));
}

function dayKey(time) {
  const d = new Date(time);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const formatTime = t => new Date(t).toLocaleString('ar-u-nu-latn', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
});

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidden = true, 2800);
}

/* ---------- النوافذ ---------- */
function closeModal() { $('modal').hidden = true; $('modalForm').onsubmit = null; }

function openModal(title, body, actions, onSubmit) {
  $('modalTitle').textContent = title;
  $('modalBody').replaceChildren(...body);
  $('modalActions').replaceChildren(...actions);
  $('modalError').textContent = '';
  $('modalForm').onsubmit = e => {
    e.preventDefault();
    if (!onSubmit) return;
    const error = onSubmit();
    if (error) $('modalError').textContent = error;
  };
  $('modal').hidden = false;
}

function confirmBox(message, okText, onOk) {
  openModal('تأكيد', [h('p', { textContent: message })], [
    button(okText, 'btn danger', () => { closeModal(); onOk(); }),
    button('إلغاء', 'btn', closeModal)
  ]);
}

const field = (label, control) => h('label', { textContent: label }, control);
const textInput = (value, decimal) => h('input', {
  type: 'text', value, autocomplete: 'off', inputMode: decimal ? 'decimal' : 'text', maxLength: 80
});
const formButtons = () => [
  h('button', { type: 'submit', className: 'btn primary', textContent: 'حفظ' }),
  button('إلغاء', 'btn', closeModal)
];

/* ---------- المواد والأقسام ---------- */
function editCategory(category) {
  const name = textInput(category ? category.name : '');
  const actions = formButtons();
  if (category) actions.push(button('حذف القسم', 'btn danger', () =>
    confirmBox(`حذف قسم "${category.name}" مع جميع مواده؟`, 'حذف', () => commit(() => {
      const gone = new Set(data.products.filter(p => p.catId === category.id).map(p => p.id));
      data.products = data.products.filter(p => !gone.has(p.id));
      data.cart = data.cart.filter(i => !gone.has(i.id));
      data.categories = data.categories.filter(c => c.id !== category.id);
    }))));
  openModal(category ? 'تعديل القسم' : 'قسم جديد', [field('اسم القسم', name)], actions, () => {
    const value = name.value.trim();
    if (!value) return 'أدخل اسم القسم';
    if (commit(() => {
      if (category) data.categories.find(c => c.id === category.id).name = value;
      else data.categories.push({ id: uid(), name: value });
    })) closeModal();
  });
  name.focus();
}

function editProduct(catId, product, focusPrice) {
  const name = textInput(product ? product.name : '');
  const price = textInput(product ? String(product.price) : '', true);
  const category = h('select', null, ...data.categories.map(c => new Option(c.name, c.id)));
  category.value = catId;
  const actions = formButtons();
  if (product) actions.push(button('حذف المادة', 'btn danger', () =>
    confirmBox(`حذف المادة "${product.name}"؟`, 'حذف', () => commit(() => {
      data.products = data.products.filter(p => p.id !== product.id);
      data.cart = data.cart.filter(i => i.id !== product.id);
    }))));
  openModal(product ? 'تعديل المادة' : 'مادة جديدة',
    [field('اسم المادة', name), field('السعر', price), field('القسم', category)], actions, () => {
      const n = name.value.trim(), p = parseNum(price.value);
      if (!n) return 'أدخل اسم المادة';
      if (!Number.isFinite(p)) return 'أدخل سعراً صحيحاً';
      const values = { name: n, price: round(p), catId: category.value };
      if (commit(() => {
        if (product) Object.assign(data.products.find(x => x.id === product.id), values);
        else data.products.push({ id: uid(), ...values });
      })) closeModal();
    });
  const target = focusPrice ? price : name;
  target.focus();
  if (focusPrice) target.select();
}

function productRow(p, categoryName) {
  const price = button(money(p.price), 'price', () => editProduct(p.catId, p, true));
  price.setAttribute('aria-label', `تعديل سعر ${p.name}`);
  return h('div', { className: 'item' },
    h('div', { className: 'name', textContent: p.name },
      categoryName ? h('small', { textContent: categoryName }) : null),
    price,
    button('✎', 'icon-btn', () => editProduct(p.catId, p)));
}

const openCategories = new Set();
function renderProducts() {
  const query = $('productSearch').value.trim();
  const list = $('categoryList');
  const names = new Map(data.categories.map(c => [c.id, c.name]));

  if (query) {
    const found = data.products.filter(p => matches(p, query));
    list.replaceChildren(found.length
      ? h('div', { className: 'card' }, ...found.map(p => productRow(p, names.get(p.catId))))
      : empty('لا توجد مادة بهذا الاسم'));
    return;
  }
  if (!data.categories.length) {
    list.replaceChildren(empty('ابدأ بإضافة قسم، مثل "مواد غذائية".'));
    return;
  }
  list.replaceChildren(...data.categories.map(c => {
    const items = data.products.filter(p => p.catId === c.id);
    const open = openCategories.has(c.id);
    const title = button(`${open ? '▾' : '◂'} ${c.name} (${items.length})`, 'cat-title', () => {
      open ? openCategories.delete(c.id) : openCategories.add(c.id);
      renderProducts();
    });
    title.setAttribute('aria-expanded', open);
    return h('div', { className: 'card' },
      h('div', { className: 'cat-head' }, title,
        button('+ مادة', 'btn', () => { openCategories.add(c.id); editProduct(c.id); }),
        button('✎', 'icon-btn', () => editCategory(c))),
      ...(open ? (items.length ? items.map(p => productRow(p)) : [empty('لا توجد مواد في هذا القسم')]) : []));
  }));
}

/* ---------- الطلبية الحالية ---------- */
const findProduct = id => data.products.find(p => p.id === id);
const lineTotal = item => round(item.price * item.qty);
const cartLines = () => data.cart.map(i => ({ ...findProduct(i.id), qty: i.qty })).filter(i => i.name);
const sumLines = lines => round(lines.reduce((sum, i) => sum + lineTotal(i), 0));

function renderResults() {
  const query = $('orderSearch').value.trim();
  const box = $('orderResults');
  box.hidden = !query;
  if (!query) return;
  const found = data.products.filter(p => matches(p, query)).slice(0, 30);
  box.replaceChildren(...(found.length ? found.map(p => {
    const b = button('', '', () => addToCart(p.id));
    b.append(h('span', { className: 'name', textContent: p.name }), h('strong', { textContent: money(p.price) }));
    return b;
  }) : [empty('لا توجد نتائج')]));
}

function addToCart(id) {
  const ok = commit(() => {
    const item = data.cart.find(i => i.id === id);
    if (item) item.qty = round(item.qty + 1);
    else data.cart.push({ id, qty: 1 });
  });
  if (!ok) return;
  $('orderSearch').value = '';
  $('orderSearch').blur();
  renderResults();
  toast('تمت الإضافة إلى الطلبية');
}

const setQty = (id, qty) => commit(() => data.cart.find(i => i.id === id).qty = qty);
const removeFromCart = id => commit(() => data.cart = data.cart.filter(i => i.id !== id));

function updateTotals() {
  $('grandTotal').textContent = money(sumLines(cartLines()));
  $('cartBadge').textContent = data.cart.length;
  $('cartBadge').hidden = !data.cart.length;
  $('completeBtn').disabled = $('clearCartBtn').disabled = !data.cart.length;
}

function cartRow(line) {
  const sub = h('span', { className: 'sub', textContent: money(lineTotal(line)) });
  const input = h('input', { type: 'text', inputMode: 'decimal', value: line.qty });
  input.setAttribute('aria-label', `كمية ${line.name}`);
  input.onfocus = () => input.select();
  // تحديث مباشر أثناء الكتابة دون إعادة رسم القائمة (حتى لا تختفي لوحة المفاتيح)
  input.oninput = () => {
    const q = parseNum(input.value);
    const item = data.cart.find(i => i.id === line.id);
    item.qty = Number.isFinite(q) ? q : 0;
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { toast('تعذر الحفظ!'); }
    sub.textContent = money(lineTotal({ price: line.price, qty: item.qty }));
    updateTotals();
  };
  const step = delta => {
    const current = data.cart.find(i => i.id === line.id).qty;
    const next = Math.round((current + delta) * 1000) / 1000;
    if (next > 0) setQty(line.id, next);
  };
  return h('div', { className: 'card cart-item' },
    h('div', { className: 'row' },
      h('div', { className: 'name', textContent: line.name },
        h('small', { textContent: `سعر الوحدة: ${money(line.price)}` })),
      button('✕', 'icon-btn', () => removeFromCart(line.id))),
    h('div', { className: 'qty' },
      button('+', 'btn', () => step(1)), input, button('−', 'btn', () => step(-1)), sub));
}

function renderCart() {
  const lines = cartLines();
  $('cartList').replaceChildren(...(lines.length ? lines.map(cartRow) : [empty('الطلبية فارغة. ابحث عن مادة لإضافتها.')]));
  updateTotals();
}

function completeSale() {
  const lines = cartLines();
  if (!lines.length) return;
  if (lines.some(i => !(i.qty > 0))) return toast('توجد مادة بكمية غير صحيحة');
  // نسخ الاسم والسعر داخل الطلبية حتى لا تتأثر بالتعديلات اللاحقة
  const sale = {
    id: uid(), time: Date.now(), total: sumLines(lines),
    items: lines.map(i => ({ name: i.name, price: i.price, qty: i.qty }))
  };
  if (commit(() => { data.sales.push(sale); data.cart = []; }))
    toast(`تم حفظ البيع: ${money(sale.total)}`);
}

/* ---------- السجل ---------- */
let today = dayKey(Date.now());
let viewedDay = today;

function deleteSale(sale) {
  openModal('حذف الطلبية', [h('p', {
    textContent: `هل تريد حذف طلبية ${formatTime(sale.time)} بمبلغ ${money(sale.total)}؟`
  })], [
    button('حذف الطلبية', 'btn danger', () => {
      closeModal();
      if (commit(() => data.sales = data.sales.filter(s => s.id !== sale.id))) toast('تم حذف الطلبية');
    }),
    button('إلغاء', 'btn', closeModal)
  ]);
}

function showSale(sale) {
  openModal('تفاصيل الطلبية', [
    h('p', { className: 'hint', textContent: formatTime(sale.time) }),
    ...sale.items.map(i => h('div', { className: 'line' },
      h('div', { className: 'name', textContent: i.name },
        h('small', { textContent: `الكمية: ${i.qty} × سعر الوحدة: ${money(i.price)}` })),
      h('strong', { textContent: money(lineTotal(i)) }))),
    h('div', { className: 'total' }, h('span', { textContent: 'المجموع' }), h('strong', { textContent: money(sale.total) }))
  ], [button('إغلاق', 'btn primary', closeModal)]);
}

function orderRow(sale) {
  const row = h('button', { type: 'button', className: 'card order' },
    h('span', { textContent: formatTime(sale.time) }), h('strong', { textContent: money(sale.total) }));
  let timer, x = 0, y = 0, longPressed = false;
  const cancel = () => clearTimeout(timer);
  const longPress = () => {
    cancel();
    if (longPressed) return;
    longPressed = true;
    if (navigator.vibrate) navigator.vibrate(30);
    deleteSale(sale);
  };
  row.onpointerdown = e => {
    cancel();
    longPressed = false;
    x = e.clientX; y = e.clientY;
    if (e.button === 0) timer = setTimeout(longPress, 600);
  };
  row.onpointermove = e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel(); };
  row.onpointerup = row.onpointercancel = row.onpointerleave = cancel;
  row.oncontextmenu = e => { e.preventDefault(); longPress(); };
  row.onclick = () => { if (!longPressed) showSale(sale); longPressed = false; };
  return row;
}

const salesOfDay = () => data.sales.filter(s => dayKey(s.time) === viewedDay).sort((a, b) => b.time - a.time);

function renderHistory() {
  const sales = salesOfDay();
  $('dateFilter').value = viewedDay;
  $('dayLabel').textContent = viewedDay === today ? 'إجمالي مبيعات اليوم' : `إجمالي مبيعات ${viewedDay}`;
  $('dayTotal').textContent = money(sales.reduce((sum, s) => sum + s.total, 0));
  $('dayCount').textContent = `عدد الطلبيات: ${sales.length}`;
  $('clearDayBtn').disabled = !sales.length;
  $('orderList').replaceChildren(...(sales.length ? sales.map(orderRow) : [empty('لا توجد طلبيات في هذا اليوم')]));
}

function clearDay() {
  const day = viewedDay;
  confirmBox('هل أنت متأكد من مسح سجل هذا اليوم؟', 'مسح', () => {
    if (commit(() => data.sales = data.sales.filter(s => dayKey(s.time) !== day))) toast('تم مسح سجل اليوم المحدد');
  });
}

/* ---------- النسخ الاحتياطي ---------- */
function exportData() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = h('a', { href: url, download: `matjari-backup-${dayKey(Date.now())}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  closeModal();
  toast('تم تجهيز النسخة الاحتياطية، تحقق من مجلد التنزيلات');
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let incoming;
    try { incoming = JSON.parse(reader.result); } catch (e) {}
    if (!isValid(incoming)) return toast('ملف النسخة الاحتياطية غير صالح');
    confirmBox(
      `سيتم استبدال كل البيانات الحالية بالنسخة (المواد: ${incoming.products.length}، الطلبيات: ${incoming.sales.length}). متابعة؟`,
      'استيراد', () => { if (commit(() => data = incoming)) toast('تم استيراد البيانات'); });
  };
  reader.onerror = () => toast('تعذرت قراءة الملف');
  reader.readAsText(file);
}

function openSettings() {
  openModal('النسخ الاحتياطي', [h('p', { textContent: 'احفظ نسخة من بياناتك بشكل دوري وأرسلها إلى مكان آمن خارج الهاتف.' })], [
    button('تصدير البيانات', 'btn primary', exportData),
    button('استيراد البيانات', 'btn', () => { closeModal(); $('importFile').click(); }),
    button('إغلاق', 'btn', closeModal)
  ]);
}

/* ---------- التشغيل ---------- */
function render() { renderProducts(); renderCart(); renderResults(); renderHistory(); }

function refreshToday() {
  const now = dayKey(Date.now());
  if (now === today) return;
  if (viewedDay === today) viewedDay = now;
  today = now;
  renderHistory();
}

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
  refreshToday();
  window.scrollTo(0, 0);
});
$('productSearch').oninput = renderProducts;
$('orderSearch').oninput = renderResults;
$('addCategoryBtn').onclick = () => editCategory();
$('completeBtn').onclick = completeSale;
$('clearCartBtn').onclick = () => confirmBox('إفراغ الطلبية الحالية دون حفظها؟', 'إفراغ', () => commit(() => data.cart = []));
$('dateFilter').onchange = e => { viewedDay = e.target.value || today; renderHistory(); };
$('todayBtn').onclick = () => { refreshToday(); viewedDay = today; renderHistory(); };
$('clearDayBtn').onclick = clearDay;
$('settingsBtn').onclick = openSettings;
$('importFile').onchange = e => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ''; };
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
setInterval(refreshToday, 60000);
// مزامنة عند فتح التطبيق في أكثر من نافذة
window.addEventListener('storage', e => { if (e.key === KEY) { data = load(); closeModal(); render(); } });

render();
if (corrupted) toast('تعذرت قراءة البيانات المحفوظة. استورد نسختك الاحتياطية.');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
