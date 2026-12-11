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
 <section class="page-heading irq-heading"><div><div class="eyebrow">ITEM REQUEST MANAGEMENT</div><h1>Request Queue</h1><p>Antrean permintaan barang dari seluruh department.</p></div><div class="heading-actions"><span id="irq-updated" class="irq-updated">Belum diperbarui</span><button type="button" class="btn btn-secondary" id="irq-refresh">↻ Refresh</button></div></section>
 <section class="irq-metrics">
 <article class="irq-metric"><span>Request Baru</span><strong id="irq-new">—</strong><small>Menunggu review Admin</small></article>
 <article class="irq-metric"><span>Dalam Proses</span><strong id="irq-progress">—</strong><small>Under Review, Approved, Issued</small></article>
 <article class="irq-metric irq-priority"><span>Prioritas</span><strong id="irq-priority">—</strong><small>Menunggu lebih dari 60 menit</small></article>
 <article class="irq-metric irq-problem"><span>Ada Masalah</span><strong id="irq-problem">—</strong><small>Delivery Issue</small></article></section>
 <section class="panel irq-panel"><div class="irq-toolbar"><div><h2>Daftar Permintaan</h2><p>Urutan antrean berdasarkan waktu pengajuan paling awal.</p></div><div class="irq-filters"><input id="irq-search" type="search" placeholder="Cari nomor, nama, Employee ID, department..." aria-label="Cari request" autocomplete="off"><select id="irq-status" aria-label="Filter status"><option value="ACTIVE">Semua Request Aktif</option><option value="ALL">Semua Status</option><option value="SUBMITTED">Submitted</option><option value="UNDER REVIEW">Under Review</option><option value="APPROVED">Approved</option><option value="ISSUED">Issued</option><option value="DELIVERY_ISSUE">Delivery Issue</option><option value="COMPLETED">Completed</option><option value="REJECTED">Rejected</option></select></div></div>
 <div id="irq-message" class="irq-message" role="status" aria-live="polite">Memuat antrean request...</div>
 <div class="table-wrapper"><table class="data-table irq-table"><thead><tr><th>Request No.</th><th>Pemohon</th><th>Department</th><th>Jenis Item</th><th>Total Qty</th><th>Waktu Pengajuan</th><th>Status</th><th>Penanggung Jawab</th></tr></thead><tbody id="irq-body"><tr><td colspan="8" class="empty-state">Memuat antrean request...</td></tr></tbody></table></div>
 <div class="irq-footer"><span id="irq-total">0 request</span><span>FIFO · Request tertua ditampilkan lebih dahulu</span></div></section>`;
 document.getElementById("irq-refresh").addEventListener("click",load);
 document.getElementById("irq-status").addEventListener("change",load);
 document.getElementById("irq-search").addEventListener("input",function(){if(searchTimer)window.clearTimeout(searchTimer);searchTimer=window.setTimeout(load,300);});
 return true;
}
function msg(v,error){const el=document.getElementById("irq-message");if(!el)return;el.textContent=v||"";el.className="irq-message"+(error?" error":"");}
function counts(c){c=c||{};[["irq-new",c.new],["irq-progress",c.in_progress],["irq-priority",c.priority],["irq-problem",c.problem]].forEach(p=>{const el=document.getElementById(p[0]);if(el)el.textContent=num(p[1]);});}
function renderRows(list){
 const body=document.getElementById("irq-body"),total=document.getElementById("irq-total");if(!body)return;list=Array.isArray(list)?list:[];
 if(total)total.textContent=num(list.length)+" request";
 if(!list.length){body.innerHTML='<tr><td colspan="8" class="empty-state">Tidak ada request yang sesuai dengan filter.</td></tr>';return;}
 body.innerHTML=list.map(r=>{
  const st=String(r.status||""),age=Number(r.age_minutes||0),ageClass=age>=60?"priority":(age>=30?"attention":"normal");
  const emp=r.employee_id?'<span class="irq-muted">ID: '+esc(r.employee_id)+'</span>':'<span class="irq-muted">Employee ID tidak tersedia</span>';
  const admin=r.responsible_admin_email?'<span class="irq-admin">'+esc(r.responsible_admin_email)+'</span>':'<span class="irq-muted">Belum ditangani</span>';
  return '<tr><td><strong class="irq-no">'+esc(r.request_no)+'</strong></td><td><strong class="irq-name">'+esc(r.requestor_name)+'</strong>'+emp+'</td><td>'+esc(r.department_name||"—")+'</td><td>'+num(r.item_types)+' item</td><td><strong class="irq-qty">'+num(r.total_quantity)+'</strong></td><td><span class="irq-date">'+esc(date(r.submitted_at))+'</span><span class="irq-age '+ageClass+'">'+esc(ageText(age))+'</span></td><td><span class="irq-status irq-status-'+slug(st)+'">'+esc(labels[st]||st)+'</span></td><td>'+admin+'</td></tr>';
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
})();