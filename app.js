(function () {
  'use strict';
  const GOVERNORATES = ['القاهرة','الجيزة','الإسكندرية','القليوبية','الدقهلية','الشرقية','الغربية','المنوفية','البحيرة','كفر الشيخ','دمياط','بورسعيد','الإسماعيلية','السويس','الفيوم','بني سويف','المنيا','أسيوط','سوهاج','قنا','الأقصر','أسوان','البحر الأحمر','الوادي الجديد','مطروح','شمال سيناء','جنوب سيناء'];
  function digits(value) {
    return String(value).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  }
  function phone(value) { return digits(value).replace(/[\s()-]/g, '').replace(/^(?:\+20|0020|20)(1\d{9})$/, '0$1'); }
  function totals(quantity) {
    const q = Number(quantity);
    if (!Number.isInteger(q) || q < 1 || q > 5) throw new Error('اختار كمية من 1 إلى 5.');
    const shipping = q >= 2 ? 0 : 70;
    return { quantity:q, subtotal:q * 499, shipping, total:q * 499 + shipping };
  }
  function validate(data) {
    const name = String(data.name || '').trim();
    const mobile = phone(data.phone || '');
    const address = String(data.address || '').trim();
    const notes = String(data.notes || '').trim();
    if (name.length < 3 || name.length > 80) throw new Error('اكتب اسمك بالكامل (3 حروف على الأقل).');
    if (!/^01[0125]\d{8}$/.test(mobile)) throw new Error('اكتب رقم موبايل مصري صحيح، 11 رقم يبدأ بـ01.');
    if (!GOVERNORATES.includes(data.governorate)) throw new Error('اختار المحافظة.');
    if (address.length < 10 || address.length > 500) throw new Error('اكتب عنوان التوصيل بالتفصيل (10 حروف على الأقل).');
    if (notes.length > 300) throw new Error('الملاحظات بحد أقصى 300 حرف.');
    return {name, phone:mobile, governorate:data.governorate, address, notes, ...totals(data.quantity), privacyNotice:'v1'};
  }
  function message(order, recorded) {
    return ['أهلاً Cmore Bag، عايز أكد الطلب ده:', `رقم المرجع: ${order.orderId}`, `المنتج: Cmore Bag — أسود`, `الكمية: ${order.quantity}`, `قيمة الشنط: ${order.subtotal} جنيه`, order.shipping === 0 ? 'الشحن: مجاني' : `الشحن: ${order.shipping} جنيه`, `الإجمالي: ${order.total} جنيه`, '', `الاسم: ${order.name}`, `الموبايل: ${order.phone}`, `المحافظة: ${order.governorate}`, `العنوان: ${order.address}`, ...(order.notes ? [`ملاحظات: ${order.notes}`] : []), '', recorded ? 'تم تسجيل البيانات إلكترونيًا. برجاء تأكيد التوفر وطريقة الدفع وموعد التوصيل.' : 'برجاء تسجيل الطلب وتأكيد التوفر وطريقة الدفع وموعد التوصيل.'].join('\n');
  }
  if (typeof module !== 'undefined') module.exports = {digits, phone, totals, validate, message, GOVERNORATES};
  if (typeof document === 'undefined') return;
  const heroImage = document.querySelector('.hero-photo');
  document.querySelectorAll('[data-hero-image]').forEach(thumb => {
    thumb.addEventListener('click', () => {
      heroImage.src = thumb.dataset.heroImage;
      heroImage.alt = thumb.dataset.heroAlt;
      document.querySelectorAll('[data-hero-image]').forEach(item => item.setAttribute('aria-pressed', String(item === thumb)));
    });
  });
  const photoButtons = Array.from(document.querySelectorAll('.zoom-photo'));
  const photoDialog = document.getElementById('photo-dialog');
  const viewerImage = document.getElementById('viewer-image');
  let photoIndex = 0;
  let previousOverflow = '';
  function showPhoto(index) {
    photoIndex = (index + photoButtons.length) % photoButtons.length;
    const item = photoButtons[photoIndex];
    const image = item.querySelector('img');
    viewerImage.src = image.src;
    viewerImage.alt = image.alt;
    document.getElementById('viewer-caption').textContent = item.dataset.caption;
    document.getElementById('viewer-count').textContent = `${photoIndex + 1} / ${photoButtons.length}`;
  }
  if (photoDialog) {
    photoButtons.forEach((item,index) => item.addEventListener('click', () => {
      showPhoto(index);
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      photoDialog.showModal();
    }));
    document.getElementById('close-photo').addEventListener('click', () => photoDialog.close());
    document.getElementById('previous-photo').addEventListener('click', () => showPhoto(photoIndex-1));
    document.getElementById('next-photo').addEventListener('click', () => showPhoto(photoIndex+1));
    photoDialog.addEventListener('close', () => {document.body.style.overflow = previousOverflow; photoButtons[photoIndex].focus();});
    photoDialog.addEventListener('click', event => {if (event.target === photoDialog) photoDialog.close();});
    photoDialog.addEventListener('keydown', event => {
      if(event.key === 'ArrowLeft') {event.preventDefault(); showPhoto(photoIndex+1);}
      if(event.key === 'ArrowRight') {event.preventDefault(); showPhoto(photoIndex-1);}
    });
  }
  const config = window.CMORE_CONFIG || {};
  const form = document.getElementById('order-form');
  const status = document.getElementById('form-status');
  const button = document.getElementById('submit-order');
  const confirmation = document.getElementById('confirmation-link');
  let current = null;
  let completed = false;
  const endpoint = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(config.orderEndpoint || '') ? config.orderEndpoint : '';
  const wa = /^\d{10,15}$/.test(config.whatsapp || '') ? config.whatsapp : '201011229961';
  const money = value => `${value.toLocaleString('en-US')} جنيه`;
  const governorate = form.elements.governorate;
  GOVERNORATES.forEach(value => { const option = document.createElement('option'); option.value = value; option.textContent = value; governorate.append(option); });
  document.getElementById('year').textContent = new Date().getFullYear();
  if (endpoint) {
    button.textContent = 'اطلب الآن';
    status.textContent = 'هنسجّل بياناتك، وبعدها يتحول طلبك لواتساب لتأكيد التفاصيل.';
  }
  function update() {
    const t = totals(form.elements.quantity.value);
    document.getElementById('quantity-label').textContent = t.quantity;
    document.getElementById('subtotal').textContent = money(t.subtotal);
    document.getElementById('shipping-price').textContent = t.shipping === 0 ? 'مجاني' : money(t.shipping);
    document.getElementById('shipping-rule').textContent = t.shipping === 0 ? 'الشحن علينا' : 'مجاني من قطعتين';
    document.getElementById('shipping-hint').textContent = t.shipping === 0 ? 'الشحن مجاني لطلبك — وفّرت 70 جنيه.' : 'اختار قطعتين أو أكثر واستمتع بشحن مجاني.';
    document.getElementById('shipping-price').classList.toggle('free-shipping', t.shipping === 0);
    document.getElementById('total').textContent = money(t.total);
  }
  form.elements.quantity.addEventListener('change', update);
  form.addEventListener('input', () => { if (completed) {current=null; completed=false; confirmation.hidden=true; button.disabled=false;} });
  function newId() { return `CM-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0,8).toUpperCase()}`; }
  function setStatus(text, error=false) { status.textContent=text; status.classList.toggle('error',error); }
  function openWhatsApp(order, recorded) {
    confirmation.href=`https://wa.me/${wa}?text=${encodeURIComponent(message(order, recorded))}`;
    confirmation.hidden=false;
    completed=true;
    button.disabled=false;
    button.textContent='افتح رسالة الطلب تاني';
    setStatus(recorded ? `اتسجل طلبك برقم ${order.orderId}. لازم تضغط «إرسال» في واتساب عشان نأكد التفاصيل معاك.` : 'رسالة طلبك جاهزة على واتساب. اضغط «إرسال» هناك عشان يوصلنا الطلب.');
    window.location.assign(confirmation.href);
  }
  function submitToSheet(order) {
    return new Promise((resolve,reject) => {
      const iframe=document.createElement('iframe');
      iframe.name=`cmore-${crypto.randomUUID()}`; iframe.hidden=true; iframe.title='تسجيل الطلب';
      const transport=document.createElement('form');
      transport.method='POST'; transport.action=endpoint; transport.target=iframe.name; transport.hidden=true;
      const field=document.createElement('input'); field.type='hidden'; field.name='payload';
      const nonce=crypto.randomUUID();
      field.value=JSON.stringify({...order, nonce, clientOrigin:window.location.origin});
      transport.append(field); document.body.append(iframe,transport);
      let timer;
      function cleanup() { clearTimeout(timer); window.removeEventListener('message',receive); transport.remove(); iframe.remove(); }
      function receive(event) {
        if (!/^https:\/\/([a-z0-9-]+[.-])?script\.googleusercontent\.com$/.test(event.origin) && event.origin !== 'https://script.google.com') return;
        const result=event.data;
        if (!result || result.type!=='cmore-order' || result.nonce!==nonce || result.orderId!==order.orderId) return;
        cleanup();
        if(result.ok) resolve(result); else reject(new Error(result.message || 'تعذر تسجيل الطلب. جرّب تاني.'));
      }
      window.addEventListener('message',receive);
      timer=setTimeout(() => {cleanup(); reject(new Error('ماقدرناش نتأكد من تسجيل الطلب. جرّب تاني بنفس البيانات؛ نفس رقم المرجع يمنع تكرار الطلب.'));},35000);
      transport.submit();
    });
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    if (completed) {window.location.assign(confirmation.href); return;}
    try {
      if(form.elements.website.value) throw new Error('تعذر إرسال الطلب.');
      const data=validate({name:form.elements.name.value,phone:form.elements.phone.value,governorate:governorate.value,address:form.elements.address.value,notes:form.elements.notes.value,quantity:form.elements.quantity.value});
      const fingerprint=JSON.stringify(data);
      if(!current || current.fingerprint!==fingerprint) current={fingerprint,order:{...data,orderId:newId()}};
      if(!endpoint) {openWhatsApp(current.order,false); return;}
      button.disabled=true; setStatus('جاري تسجيل الطلب… استنى لحظة.');
      await submitToSheet(current.order);
      openWhatsApp(current.order,true);
    } catch(error) {button.disabled=false;setStatus(error.message || 'حصلت مشكلة. جرّب تاني أو تواصل معانا على واتساب.',true);}
  });
  update();
})();
