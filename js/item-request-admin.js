(function () {
"use strict";
let activeRequest=0, searchTimer=null, refreshTimer=null;
const labels={"SUBMITTED":"SUBMITTED","UNDER REVIEW":"UNDER REVIEW","APPROVED":"APPROVED","ISSUED":"ISSUED","DELIVERY_ISSUE":"DELIVERY ISSUE","COMPLETED":"COMPLETED","REJECTED":"REJECTED"};
function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);}
function num(v){return Number(v||0).toLocaleString("id-ID",{maximumFractionDigits:2});}
function date(v){const d=v?new Date(v):null;if(!d||Number.isNaN(d.getTime()))return "—";return new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(d);}
function ageText(v){const n=Math.max(0,Number(v||0)),h=Math.floor(n/60),m=Math.floor(n%60);if(n<60)return Math.floor(n)+" mnt";if(h<24)return h+" jam "+m+" mnt";return Math.floor(h/24)+" hari "+(h%24)+" jam";}
function slug(v){return String(v||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");}
function shell(){
 const root=document.getElementById("page-content");if(!root)return false;
 root.innerHTML=`
 <section class="page-heading irq-heading"><div><div class="eyebrow">ITEM REQUEST MANAGEMENT</div><h1>Antrean Permintaan</h1><p>Antrean permintaan barang dari seluruh department.</p></div><div class="heading-actions"><span id="irq-updated" class="irq-updated">Belum diperbarui</span><button type="button" class="btn btn-secondary" id="irq-refresh">↻ Muat Ulang</button></div></section>
 <section class="irq-metrics">
 <article class="irq-metric"><span>Request Baru</span><strong id="irq-new">—</strong><small>Menunggu review Admin</small></article>
 <article class="irq-metric"><span>Dalam Proses</span><strong id="irq-progress">—</strong><small>Under Review, Approved, Issued</small></article>
 <article class="irq-metric irq-priority"><span>Prioritas</span><strong id="irq-priority">—</strong><small>Menunggu lebih dari 60 menit</small></article>
 <article class="irq-metric irq-problem"><span>Ada Masalah</span><strong id="irq-problem">—</strong><small>Delivery Issue</small></article></section>
 <section class="panel irq-panel"><div class="irq-toolbar"><div><h2>Daftar Permintaan</h2><p>Urutan antrean berdasarkan waktu pengajuan paling awal.</p></div><div class="irq-filters"><input id="irq-search" type="search" placeholder="Cari nomor, nama, Employee ID, department..." aria-label="Cari request" autocomplete="off"><select id="irq-status" aria-label="Filter status"><option value="ACTIVE">Semua Request Aktif</option><option value="ALL">Semua Status</option><option value="SUBMITTED">Submitted</option><option value="UNDER REVIEW">Under Review</option><option value="APPROVED">Approved</option><option value="ISSUED">Issued</option><option value="DELIVERY_ISSUE">Delivery Issue</option><option value="COMPLETED">Completed</option><option value="REJECTED">Rejected</option></select></div></div>
 <div id="irq-message" class="irq-message" role="status" aria-live="polite">Memuat antrean request...</div>
 <div class="table-wrapper"><table class="data-table irq-table"><thead><tr><th>Request No.</th><th>Pemohon</th><th>Department</th><th>Jenis Item</th><th>Total Qty</th><th>Waktu Pengajuan</th><th>Status</th><th>Penanggung Jawab</th><th>Aksi</th></tr></thead><tbody id="irq-body"><tr><td colspan="9" class="empty-state">Memuat antrean request...</td></tr></tbody></table></div>
 <div class="irq-footer"><span id="irq-total">0 request</span><span>FIFO · Request tertua ditampilkan lebih dahulu</span></div></section>`;
 document.getElementById("irq-refresh").addEventListener("click",load);
 document.getElementById("irq-status").addEventListener("change",load);
 document.getElementById("irq-search").addEventListener("input",function(){if(searchTimer)window.clearTimeout(searchTimer);searchTimer=window.setTimeout(load,300);});
 document.getElementById("irq-body").addEventListener("click",function(event){
  const button=event.target.closest("[data-open-request]");
  if(button) openDetail(button.getAttribute("data-open-request"));
 });
 return true;
}
function msg(v,error){const el=document.getElementById("irq-message");if(!el)return;el.textContent=v||"";el.className="irq-message"+(error?" error":"");}
function counts(c){c=c||{};[["irq-new",c.new],["irq-progress",c.in_progress],["irq-priority",c.priority],["irq-problem",c.problem]].forEach(p=>{const el=document.getElementById(p[0]);if(el)el.textContent=num(p[1]);});}
function renderRows(list){
 const body=document.getElementById("irq-body"),total=document.getElementById("irq-total");if(!body)return;list=Array.isArray(list)?list:[];
 if(total)total.textContent=num(list.length)+" request";
 if(!list.length){body.innerHTML='<tr><td colspan="9" class="empty-state">Tidak ada request yang sesuai dengan filter.</td></tr>';return;}
 body.innerHTML=list.map(r=>{
  const st=String(r.status||""),age=Number(r.age_minutes||0),ageClass=age>=60?"priority":(age>=30?"attention":"normal");
  const emp=r.employee_id?'<span class="irq-muted">ID: '+esc(r.employee_id)+'</span>':'<span class="irq-muted">Employee ID tidak tersedia</span>';
  const admin=r.responsible_admin_email?'<span class="irq-admin">'+esc(r.responsible_admin_email)+'</span>':'<span class="irq-muted">Belum ditangani</span>';
  return '<tr><td><strong class="irq-no">'+esc(r.request_no)+'</strong></td><td><strong class="irq-name">'+esc(r.requestor_name)+'</strong>'+emp+'</td><td>'+esc(r.department_name||"—")+'</td><td>'+num(r.item_types)+' item</td><td><strong class="irq-qty">'+num(r.total_quantity)+'</strong></td><td><span class="irq-date">'+esc(date(r.submitted_at))+'</span><span class="irq-age '+ageClass+'">'+esc(ageText(age))+'</span></td><td><span class="irq-status irq-status-'+slug(st)+'">'+esc(labels[st]||st)+'</span></td><td>'+admin+'</td><td><button type="button" class="btn btn-secondary irq-detail-btn" data-open-request="'+esc(r.request_id)+'">Detail</button></td></tr>';
 }).join("");
}
function load(){
 const search=document.getElementById("irq-search"),status=document.getElementById("irq-status"),btn=document.getElementById("irq-refresh");
 if(!search||!status||!window.google||!google.script||!google.script.run)return;
 const id=++activeRequest;if(btn){btn.disabled=true;btn.textContent="Memuat...";}msg("Memuat antrean request...");
 google.script.run.withSuccessHandler(result=>{
  if(id!==activeRequest)return;
  if(!result||result.ok===false){msg((result&&result.message)||"Data antrean tidak dapat dimuat.",true);renderRows([]);}
  else{counts(result.counts);renderRows(result.requests);msg("");const stamp=document.getElementById("irq-updated");if(stamp)stamp.textContent="Diperbarui "+new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(new Date());}
  if(btn){btn.disabled=false;btn.textContent="↻ Refresh";}
 }).withFailureHandler(error=>{
  if(id!==activeRequest)return;msg(error&&error.message?error.message:"Gagal memuat antrean request.",true);renderRows([]);
  if(btn){btn.disabled=false;btn.textContent="↻ Refresh";}
 }).getItemRequestAdminQueue({search:search.value.trim(),status:status.value||"ACTIVE"});
}
window.initWmsItemRequestQueuePage=function(){
 if(shell())load();
 if(!refreshTimer)refreshTimer=window.setInterval(function(){
  if(document.getElementById("irq-body"))load();
 },30000);
};

let activeDetailId = "";
let detailRequestId = 0;
function openDetail(id) {
 if(!id)return;
 activeDetailId=id;
 if(typeof window.wmsNavigateTo==="function") window.wmsNavigateTo("item-request-detail");
 else window.initWmsItemRequestDetailPage();
}
function detailMsg(value,error) {
 const el=document.getElementById("ird-message");if(!el)return;
 el.textContent=value||"";el.className="ird-message"+(error?" error":"");
}
function eventSummary(e) {
 const d=e.details||{};
 if(d.responsible_admin_email)return "Penanggung jawab: "+d.responsible_admin_email;
 if(d.previous_admin_email||d.new_admin_email)return (d.previous_admin_email||"—")+" → "+(d.new_admin_email||"—");
 if(d.item_count!=null)return d.item_count+" jenis item";
 if(d.category)return d.category+(d.explanation?": "+d.explanation:"");
 if(d.transaction_id)return "Transaksi "+d.transaction_id;
 return d.message||"—";
}
function renderRequestDetail(data) {
 const root=document.getElementById("ird-content");if(!root)return;
 const r=data.request||{},items=Array.isArray(data.items)?data.items:[],stock=Array.isArray(data.stock_check)?data.stock_check:[],
 events=Array.isArray(data.events)?data.events:[],history=Array.isArray(data.ownership_history)?data.ownership_history:[];
 const shortage=stock.some(x=>Number(x.shortage_quantity||0)>0),status=String(r.status||"");
 const itemRows=items.map((it,i)=>{
  const s=stock.find(x=>x.request_item_id===it.request_item_id)||{};
  return '<tr><td>'+(i+1)+'</td><td><strong>'+esc(it.item_name)+'</strong><span class="irq-muted">'+esc(it.item_code)+'</span></td><td>'+esc(it.uom_name||"—")+'</td><td class="ird-number">'+num(it.quantity)+'</td>'+
   (stock.length?'<td class="ird-number">'+num(s.available_quantity)+'</td><td class="ird-number '+(Number(s.shortage_quantity||0)>0?'ird-shortage':'ird-ok')+'">'+num(s.shortage_quantity)+'</td>':'')+'</tr>';
 }).join("");
 const ownershipRows=history.map(h=>'<tr><td>'+esc(date(h.changed_at))+'</td><td>'+esc(h.previous_admin_email||"—")+'</td><td>'+esc(h.new_admin_email||"—")+'</td><td>'+esc(h.changed_by_email||"—")+'</td></tr>').join("");
 const eventRows=events.map(e=>'<tr><td>'+esc(date(e.created_at))+'</td><td>'+esc(e.event_type||"—")+'</td><td>'+esc(e.actor_type||"—")+'</td><td>'+esc(e.actor_email||"—")+'</td><td>'+esc(eventSummary(e))+'</td></tr>').join("");
 const canTakeOver=["UNDER REVIEW","APPROVED","ISSUED","DELIVERY_ISSUE"].includes(status);
 root.innerHTML=
 '<section class="ird-summary-grid">'+
 '<article class="ird-summary-card"><span>Request Number</span><strong class="irq-no">'+esc(r.request_no||"—")+'</strong></article>'+
 '<article class="ird-summary-card"><span>Status</span><strong><span class="irq-status irq-status-'+slug(status)+'">'+esc(labels[status]||status)+'</span></strong></article>'+
 '<article class="ird-summary-card"><span>Penanggung Jawab</span><strong class="ird-admin">'+esc(r.responsible_admin_email||"Belum ditangani")+'</strong></article>'+
 '<article class="ird-summary-card"><span>Waktu Pengajuan</span><strong>'+esc(date(r.submitted_at))+'</strong></article></section>'+
 '<section class="panel ird-panel"><div class="ird-panel-heading"><div><h2>Informasi Pemohon</h2><p>Identitas dan alasan pengajuan.</p></div>'+
 (canTakeOver?'<button type="button" class="btn btn-secondary" id="ird-takeover">Ambil Alih Request</button>':'')+'</div>'+
 '<div class="ird-info-grid"><div><label>Nama Pemohon</label><strong>'+esc(r.requestor_name||"—")+'</strong></div>'+
 '<div><label>Employee ID</label><strong>'+esc(r.employee_id||"Tidak tersedia")+'</strong></div>'+
 '<div><label>Department</label><strong>'+esc(data.department_name||r.department_name||"—")+'</strong></div>'+
 '<div><label>Mulai Direview</label><strong>'+esc(date(r.review_started_at))+'</strong></div>'+
 '<div class="ird-reason"><label>Alasan Request</label><p>'+esc(r.reason||"—").replace(/\n/g,"<br>")+'</p></div></div></section>'+
 '<section class="panel ird-panel"><div class="ird-panel-heading"><div><h2>Daftar Item</h2><p>Item dan jumlah yang diminta pemohon.</p></div><span class="ird-count">'+items.length+' jenis item</span></div>'+
 '<div class="table-wrapper"><table class="data-table ird-table"><thead><tr><th>No.</th><th>Barang</th><th>UOM</th><th>Diminta</th>'+(stock.length?'<th>Available</th><th>Kekurangan</th>':'')+'</tr></thead>'+
 '<tbody>'+(itemRows||'<tr><td colspan="6" class="empty-state">Tidak ada item.</td></tr>')+'</tbody></table></div>'+
 (stock.length?'<div class="ird-stock-note '+(shortage?'warning':'success')+'">'+(shortage?'Terdapat item dengan stok AVAILABLE yang belum mencukupi.':'Seluruh item memiliki stok AVAILABLE yang mencukupi.')+'</div>':'')+'</section>'+
 (status==="UNDER REVIEW"?'<section class="panel ird-panel ird-decision-panel"><div class="ird-panel-heading"><div><h2>Keputusan Admin</h2><p>Request dapat diproses atau ditolak setelah pemeriksaan.</p></div></div><div class="ird-decision-actions"><button type="button" class="btn btn-primary" id="ird-approve" '+((stock.length>0&&items.length>0&&!shortage)?'':'disabled')+'>Approve &amp; Process Issue</button><button type="button" class="btn btn-danger" id="ird-show-reject">Decline / Reject</button></div>'+(shortage?'<p class="ird-decision-hint error">Approve tidak tersedia karena stok AVAILABLE belum mencukupi.</p>':stock.length===0?'<p class="ird-decision-hint">Pemeriksaan stok belum tersedia. Approve dinonaktifkan untuk keamanan.</p>':'')+'<div id="ird-reject-form" class="ird-reject-form hidden"><label for="ird-rejection-category">Kategori Penolakan *</label><select id="ird-rejection-category"><option value="">Pilih alasan penolakan</option><option value="STOK_TIDAK_CUKUP">Stok tidak cukup</option><option value="ITEM_TIDAK_TERSEDIA">Item tidak tersedia</option><option value="TIDAK_SESUAI_KETENTUAN">Tidak sesuai ketentuan</option><option value="LAINNYA">Lainnya</option></select><label for="ird-rejection-explanation">Penjelasan (wajib untuk kategori Lainnya)</label><textarea id="ird-rejection-explanation" rows="3" maxlength="2000" placeholder="Tambahkan penjelasan jika diperlukan..."></textarea><div class="ird-reject-actions"><button type="button" class="btn btn-danger" id="ird-confirm-reject">Konfirmasi Penolakan</button><button type="button" class="btn btn-secondary" id="ird-cancel-reject">Batal</button></div></div></section>':'')+
 (r.rejection_category?'<section class="panel ird-panel"><div class="ird-panel-heading"><div><h2>Informasi Penolakan</h2></div></div><p>'+esc(r.rejection_category)+'</p><p>'+esc(r.rejection_explanation||"Tidak ada penjelasan tambahan.")+'</p></section>':'')+
 (r.issue_transaction_id?'<section class="panel ird-panel"><div class="ird-panel-heading"><div><h2>Transaksi ISSUE</h2></div></div><p>'+esc(r.issue_transaction_id)+'</p></section>':'')+
 '<section class="panel ird-panel"><div class="ird-panel-heading"><div><h2>Riwayat Penanggung Jawab</h2><p>Perubahan kepemilikan request.</p></div></div>'+
 '<div class="table-wrapper"><table class="data-table ird-table"><thead><tr><th>Waktu</th><th>Sebelumnya</th><th>Admin Baru</th><th>Diubah Oleh</th></tr></thead><tbody>'+
 (ownershipRows||'<tr><td colspan="4" class="empty-state">Belum ada perpindahan penanggung jawab.</td></tr>')+'</tbody></table></div></section>'+
 '<section class="panel ird-panel"><div class="ird-panel-heading"><div><h2>Aktivitas Request</h2><p>Catatan aktivitas yang tercatat di sistem.</p></div></div>'+
 '<div class="table-wrapper"><table class="data-table ird-table"><thead><tr><th>Waktu</th><th>Aktivitas</th><th>Tipe Aktor</th><th>Aktor</th><th>Ringkasan</th></tr></thead><tbody>'+
 (eventRows||'<tr><td colspan="5" class="empty-state">Belum ada aktivitas.</td></tr>')+'</tbody></table></div></section>';
 const take=document.getElementById("ird-takeover");if(take)take.addEventListener("click",takeOverRequest);
 const approve=document.getElementById("ird-approve");if(approve)approve.addEventListener("click",approveAndIssueRequest);
 const showReject=document.getElementById("ird-show-reject");if(showReject)showReject.addEventListener("click",function(){const form=document.getElementById("ird-reject-form");if(form)form.classList.remove("hidden");});
 const cancelReject=document.getElementById("ird-cancel-reject");if(cancelReject)cancelReject.addEventListener("click",function(){const form=document.getElementById("ird-reject-form");if(form)form.classList.add("hidden");});
 const confirmReject=document.getElementById("ird-confirm-reject");if(confirmReject)confirmReject.addEventListener("click",rejectItemRequest);
}
function approveAndIssueRequest() {
 const btn=document.getElementById("ird-approve");
 if(!activeDetailId||!btn||btn.disabled)return;
 if(!window.confirm("Approve request ini dan proses pengeluaran seluruh barang melalui transaksi ISSUE? Stok akan berkurang setelah transaksi berhasil."))return;
 btn.disabled=true;btn.textContent="Memproses ISSUE...";
 google.script.run.withSuccessHandler(result=>{
  if(!result||result.ok===false){detailMsg((result&&result.message)||"Request gagal diproses.",true);btn.disabled=false;btn.textContent="Approve & Process Issue";return;}
  detailMsg(result.message||"Request berhasil diproses menjadi ISSUE.",false);
  loadRequestDetail();
 }).withFailureHandler(error=>{
  detailMsg(error&&error.message?error.message:"Gagal memproses ISSUE.",true);
  btn.disabled=false;btn.textContent="Approve & Process Issue";
 }).approveProcessItemRequest({request_id:activeDetailId});
}
function rejectItemRequest() {
 const category=document.getElementById("ird-rejection-category");
 const explanation=document.getElementById("ird-rejection-explanation");
 const btn=document.getElementById("ird-confirm-reject");
 if(!category||!category.value){detailMsg("Pilih kategori penolakan terlebih dahulu.",true);return;}
 if(category.value==="LAINNYA"&&(!explanation||!explanation.value.trim())){detailMsg("Penjelasan wajib diisi untuk kategori Lainnya.",true);return;}
 if(!window.confirm("Tolak request ini? Request yang ditolak akan tersimpan dalam riwayat."))return;
 if(btn){btn.disabled=true;btn.textContent="Menyimpan...";}
 google.script.run.withSuccessHandler(result=>{
  if(!result||result.ok===false){detailMsg((result&&result.message)||"Request gagal ditolak.",true);if(btn){btn.disabled=false;btn.textContent="Konfirmasi Penolakan";}return;}
  detailMsg("Request berhasil ditolak.",false);
  loadRequestDetail();
 }).withFailureHandler(error=>{
  detailMsg(error&&error.message?error.message:"Gagal menolak request.",true);
  if(btn){btn.disabled=false;btn.textContent="Konfirmasi Penolakan";}
 }).rejectItemRequest({request_id:activeDetailId,rejection_category:category.value,explanation:explanation?explanation.value.trim():""});
}
function loadRequestDetail() {
 const id=++detailRequestId;
 if(!activeDetailId){detailMsg("ID request tidak ditemukan. Kembali ke Request Queue.",true);return;}
 detailMsg("Memuat detail request...");
 const root=document.getElementById("ird-content");if(root)root.innerHTML="";
 google.script.run.withSuccessHandler(result=>{
  if(id!==detailRequestId)return;
  if(!result||result.ok===false||!result.request){detailMsg((result&&result.message)||"Detail request tidak dapat dimuat.",true);return;}
  google.script.run.withSuccessHandler(deptResult=>{
    if(id!==detailRequestId)return;
    const departments=deptResult&&Array.isArray(deptResult.departments)?deptResult.departments:[];
    const match=departments.find(d=>d.department_id===result.request.department_id);
    if(match)result.department_name=match.department_name;
    detailMsg("");renderRequestDetail(result);
  }).withFailureHandler(()=>{
    if(id!==detailRequestId)return;
    detailMsg("");renderRequestDetail(result);
  }).getItemRequestAdminDepartments();
 }).withFailureHandler(error=>{
  if(id!==detailRequestId)return;
  detailMsg(error&&error.message?error.message:"Gagal memuat detail request.",true);
 }).getItemRequestAdminDetail({request_id:activeDetailId});
}
function takeOverRequest() {
 const btn=document.getElementById("ird-takeover");if(btn){btn.disabled=true;btn.textContent="Memproses...";}
 google.script.run.withSuccessHandler(result=>{
  if(!result||result.ok===false){detailMsg((result&&result.message)||"Request gagal diambil alih.",true);if(btn){btn.disabled=false;btn.textContent="Ambil Alih Request";}return;}
  loadRequestDetail();
 }).withFailureHandler(error=>{
  detailMsg(error&&error.message?error.message:"Gagal mengambil alih request.",true);
  if(btn){btn.disabled=false;btn.textContent="Ambil Alih Request";}
 }).takeOverItemRequest({request_id:activeDetailId});
}
window.wmsOpenItemRequestDetail=openDetail;
window.initWmsItemRequestDetailPage=function(){
 const root=document.getElementById("page-content");if(!root)return;
 root.innerHTML='<section class="page-heading irq-heading"><div><div class="eyebrow">ITEM REQUEST MANAGEMENT</div><h1>Detail Permintaan</h1><p>Informasi lengkap permintaan barang, pemeriksaan stok, dan aktivitas request.</p></div><div class="heading-actions"><button type="button" class="btn btn-secondary" id="ird-back">← Kembali ke Queue</button></div></section><div id="ird-message" class="ird-message" role="status" aria-live="polite">Memuat detail request...</div><div id="ird-content"></div>';
 document.getElementById("ird-back").addEventListener("click",function(){if(typeof window.wmsNavigateTo==="function")window.wmsNavigateTo("item-request-queue");});
 loadRequestDetail();
};

})();
