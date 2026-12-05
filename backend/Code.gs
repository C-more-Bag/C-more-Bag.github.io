/** Cmore Bag: deploy as Apps Script Web app (execute as owner; access Anyone).
 * Secrets belong in Project Settings > Script properties, never in GitHub.
 * Required: TELEGRAM_BOT_TOKEN. Run setup() once, then deploy and set config.js.
 */
const CMORE_HEADERS = ['Order ID','Created at','Name','Phone','Governorate','Address','Quantity','Subtotal EGP','Shipping EGP','Total EGP','Notes','Privacy notice','Telegram status','Telegram attempts','Telegram updated at'];

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TELEGRAM_CHAT_ID')) props.setProperty('TELEGRAM_CHAT_ID', '8195129373');
  if (!props.getProperty('ALLOWED_ORIGIN')) props.setProperty('ALLOWED_ORIGIN', 'https://c-more-bag.github.io');
  if (!props.getProperty('SHEET_ID')) {
    const book = SpreadsheetApp.create('Cmore Bag — Orders');
    props.setProperty('SHEET_ID', book.getId());
  }
  const sheet = ordersSheet_();
  if (sheet.getLastRow() === 0) sheet.appendRow(CMORE_HEADERS);
  sheet.setFrozenRows(1);
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'retryTelegram')) {
    ScriptApp.newTrigger('retryTelegram').timeBased().everyMinutes(5).create();
  }
  return {sheetUrl:sheet.getParent().getUrl()};
}

function ordersSheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('STORE_NOT_READY');
  const book = SpreadsheetApp.openById(id);
  return book.getSheetByName('Orders') || book.insertSheet('Orders');
}

function normalizePhone_(value) {
  return String(value || '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\s()-]/g, '').replace(/^(?:\+20|0020|20)(1\d{9})$/, '0$1');
}

function validateOrder_(data) {
  const regions = ['القاهرة','الجيزة','الإسكندرية','القليوبية','الدقهلية','الشرقية','الغربية','المنوفية','البحيرة','كفر الشيخ','دمياط','بورسعيد','الإسماعيلية','السويس','الفيوم','بني سويف','المنيا','أسيوط','سوهاج','قنا','الأقصر','أسوان','البحر الأحمر','الوادي الجديد','مطروح','شمال سيناء','جنوب سيناء'];
  const order = {
    orderId:String(data.orderId || ''), name:String(data.name || '').trim(),
    phone:normalizePhone_(data.phone), governorate:String(data.governorate || ''),
    address:String(data.address || '').trim(), quantity:Number(data.quantity), notes:String(data.notes || '').trim()
  };
  if (!/^CM-[A-Z0-9]{6,12}-[A-F0-9]{8}$/.test(order.orderId) ||
      order.name.length < 3 || order.name.length > 80 || !/^01[0125]\d{8}$/.test(order.phone) ||
      !regions.includes(order.governorate) || order.address.length < 10 || order.address.length > 500 ||
      order.notes.length > 300 || !Number.isInteger(order.quantity) || order.quantity < 1 || order.quantity > 5) {
    throw new Error('INVALID_ORDER');
  }
  order.subtotal = order.quantity * 499;
  order.shipping = order.quantity >= 2 ? 0 : 70;
  order.total = order.subtotal + order.shipping;
  return order;
}

// Prevent customer text from being interpreted as spreadsheet formulas.
function cellText_(value) { return "'" + String(value); }

function doPost(event) {
  let raw = {}, origin = '', response = {type:'cmore-order', ok:false};
  try {
    const props = PropertiesService.getScriptProperties();
    const payload = event && event.parameter && event.parameter.payload;
    if (!payload || payload.length > 6000) throw new Error('INVALID_ORDER');
    raw = JSON.parse(payload);
    origin = props.getProperty('ALLOWED_ORIGIN') || '';
    if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin) || raw.clientOrigin !== origin) throw new Error('INVALID_ORIGIN');
    if (!/^[a-f0-9-]{36}$/.test(String(raw.nonce || ''))) throw new Error('INVALID_ORDER');
    response.nonce = raw.nonce;
    response.orderId = String(raw.orderId || '').slice(0,40);
    const order = validateOrder_(raw);
    if (!props.getProperty('TELEGRAM_BOT_TOKEN') || !props.getProperty('TELEGRAM_CHAT_ID')) throw new Error('STORE_NOT_READY');
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const sheet = ordersSheet_();
      if (sheet.getLastRow() === 0) throw new Error('STORE_NOT_READY');
      const found = sheet.getRange(1,1,Math.max(1,sheet.getLastRow()),1).createTextFinder(order.orderId).matchEntireCell(true).findNext();
      if (found) {
        const row = sheet.getRange(found.getRow(),1,1,15).getValues()[0];
        // A retry may reuse an ID only for the same customer and order.
        const same = [row[2],row[3],row[4],row[5],row[10]].map(String).map(s => s.replace(/^'/,'')).join('\n') === [order.name,order.phone,order.governorate,order.address,order.notes].join('\n') && Number(row[6]) === order.quantity;
        if (!same) throw new Error('ID_CONFLICT');
        response.ok = true;
      } else {
        const cache = CacheService.getScriptCache();
        const hash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,order.phone));
        const rateKey = 'rate:' + hash;
        const count = Number(cache.get(rateKey) || 0);
        if (count >= 5) throw new Error('RATE_LIMIT');
        sheet.appendRow([order.orderId,new Date(),cellText_(order.name),cellText_(order.phone),cellText_(order.governorate),cellText_(order.address),order.quantity,order.subtotal,order.shipping,order.total,cellText_(order.notes),'notice-v1','pending',0,'']);
        SpreadsheetApp.flush();
        cache.put(rateKey,String(count+1),3600);
        // The durable sheet record is authoritative, even if Telegram is unavailable.
        response.ok = true;
        try { notifyRow_(sheet,sheet.getLastRow(),order); } catch (_) { /* scheduled retry owns failures */ }
      }
    } finally { lock.releaseLock(); }
  } catch (error) {
    const messages = {
      INVALID_ORDER:'راجع بياناتك واكتب رقم موبايل وعنوان صحيحين.',
      INVALID_ORIGIN:'خدمة تسجيل الطلبات مش مفعّلة للرابط ده. تواصل معانا على واتساب.',
      STORE_NOT_READY:'تسجيل الطلبات غير متاح مؤقتًا. تواصل معانا على واتساب.',
      ID_CONFLICT:'رقم المرجع مستخدم لطلب مختلف. حدّث الصفحة وحاول تاني.',
      RATE_LIMIT:'فيه طلبات كتير من الرقم ده. تواصل معانا على واتساب لتأكيد طلبك.'
    };
    response.message = messages[error.message] || 'ماقدرناش نتأكد من تسجيل الطلب. جرّب تاني بنفس البيانات أو تواصل على واتساب.';
  }
  // JSON is encoded so untrusted customer text cannot close the script element.
  const encoded = JSON.stringify(JSON.stringify(response)).replace(/</g,'\\u003c');
  const target = JSON.stringify(origin || 'https://c-more-bag.github.io').replace(/</g,'\\u003c');
  return HtmlService.createHtmlOutput('<!doctype html><html><body><script>window.top.postMessage(JSON.parse(' + encoded + '),' + target + ');</script></body></html>').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function notifyRow_(sheet, rowNumber, order) {
  const props = PropertiesService.getScriptProperties();
  const values = sheet.getRange(rowNumber,13,1,3).getValues()[0];
  if (values[0] === 'sent') return;
  const attempts = Number(values[1] || 0) + 1;
  sheet.getRange(rowNumber,14,1,2).setValues([[attempts,new Date()]]);
  const text = ['طلب جديد — Cmore Bag', 'رقم الطلب: '+order.orderId, 'الاسم: '+order.name, 'الموبايل: '+order.phone, 'المحافظة: '+order.governorate, 'العنوان: '+order.address, 'الكمية: '+order.quantity, 'الشنط: '+order.subtotal+' جنيه', order.shipping === 0 ? 'الشحن: مجاني' : 'الشحن: '+order.shipping+' جنيه', 'الإجمالي: '+order.total+' جنيه', 'ملاحظات: '+(order.notes || '—'), 'الحالة: بانتظار التأكيد مع العميل على واتساب'].join('\n');
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot'+props.getProperty('TELEGRAM_BOT_TOKEN')+'/sendMessage',{
    method:'post', contentType:'application/json', payload:JSON.stringify({chat_id:props.getProperty('TELEGRAM_CHAT_ID'),text:text}), muteHttpExceptions:true
  });
  if (res.getResponseCode() === 200 && JSON.parse(res.getContentText()).ok) sheet.getRange(rowNumber,13).setValue('sent');
}

function retryTelegram() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const sheet = ordersSheet_();
    const last = sheet.getLastRow();
    if (last < 2) return;
    const data = sheet.getRange(2,1,last-1,15).getValues();
    let handled = 0;
    data.forEach((r,index) => {
      if (r[12] === 'sent' || Number(r[13]) >= 12 || handled >= 15) return;
      handled++;
      const clean = value => String(value).replace(/^'/,'');
      try { notifyRow_(sheet,index+2,{orderId:r[0],name:clean(r[2]),phone:clean(r[3]),governorate:clean(r[4]),address:clean(r[5]),quantity:r[6],subtotal:r[7],shipping:Number(r[8]),total:r[9],notes:clean(r[10])}); } catch (_) { /* keep pending for next run */ }
    });
  } finally { lock.releaseLock(); }
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({service:'Cmore Bag orders',ok:true})).setMimeType(ContentService.MimeType.JSON);
}
