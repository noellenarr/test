const db = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_KEY);

let members = [];   // rows from dues_members
let payments = [];  // rows from dues_payments
let settings = { active_amount: 350, pnm_amount: 350 }; // default dues amounts
let statusFilter = "all";
let typeFilter = "all";

const $ = (id) => document.getElementById(id);
const money = (n) => "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = (n) => Math.round(n * 100) / 100;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const typeName = (t) => (t === "pnm" ? "PNM" : "Active");
const duesFor = (type) => Number(type === "pnm" ? settings.pnm_amount : settings.active_amount);

/* ---------- Login ---------- */

async function showCorrectView() {
  const { data } = await db.auth.getSession();
  const loggedIn = !!data.session;
  $("auth-view").classList.toggle("hidden", loggedIn);
  $("app-view").classList.toggle("hidden", !loggedIn);
  $("logout").classList.toggle("hidden", !loggedIn);
  if (loggedIn) loadData();
}

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const mode = e.submitter?.dataset.mode || "login";
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const msg = $("auth-msg");
  msg.className = "msg";
  msg.textContent = "Working...";

  const { data, error } = mode === "signup"
    ? await db.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } })
    : await db.auth.signInWithPassword({ email, password });

  if (error) { msg.textContent = error.message; return; }
  if (mode === "signup" && !data.session) {
    msg.className = "msg ok";
    msg.textContent = "Check your email to confirm your account, then log in.";
    return;
  }
  msg.textContent = "";
  showCorrectView();
});

$("logout").addEventListener("click", async () => {
  await db.auth.signOut();
  showCorrectView();
});

/* ---------- Data ---------- */

async function loadData() {
  const [m, p, s] = await Promise.all([
    db.from("dues_members").select("*").order("name"),
    db.from("dues_payments").select("*").order("paid_at"),
    db.from("dues_settings").select("*").maybeSingle(),
  ]);
  const err = m.error || p.error || s.error;
  if (err) { $("list-msg").textContent = "Could not load data: " + err.message; return; }
  members = m.data;
  payments = p.data;
  if (s.data) settings = s.data;
  $("s-active").value = settings.active_amount;
  $("s-pnm").value = settings.pnm_amount;
  updatePreview();
  render();
}

function infoFor(member) {
  const mine = payments.filter((p) => p.member_id === member.id);
  const owed = Number(member.amount_owed);
  const paid = round2(mine.reduce((sum, p) => sum + Number(p.amount), 0));
  const balance = round2(Math.max(owed - paid, 0));
  const parts = member.plan_parts;
  const partsPaid = mine.length;
  const installment = round2(owed / parts);
  // Next payment is one installment, or whatever is left on the last part.
  const nextAmount = partsPaid >= parts - 1 ? balance : Math.min(installment, balance);
  let status = "unpaid";
  if (balance === 0) status = "paid";
  else if (paid > 0) status = "partial";
  return { owed, paid, balance, parts, partsPaid, installment, nextAmount, status };
}

/* ---------- Drawing the page ---------- */

function render() {
  // Dashboard
  let total = 0, collected = 0, fullyPaid = 0;
  for (const m of members) {
    const i = infoFor(m);
    total += i.owed;
    collected += Math.min(i.paid, i.owed);
    if (i.status === "paid") fullyPaid++;
  }
  const pct = total > 0 ? Math.round((collected / total) * 100) : 0;
  $("stat-collected").textContent = money(collected);
  $("stat-total").textContent = money(total);
  $("stat-owed").textContent = money(total - collected);
  $("stat-paid").textContent = `${fullyPaid} / ${members.length}`;
  $("bar-fill").style.width = pct + "%";
  $("bar-pct").textContent = pct + "% collected";
  $("bar-label").textContent = `${members.length - fullyPaid} members still owe`;

  // Member table
  const search = $("search").value.trim().toLowerCase();
  const shown = members.filter((m) => {
    const s = infoFor(m).status;
    if (statusFilter === "paid" && s !== "paid") return false;
    if (statusFilter === "unpaid" && s === "paid") return false;
    if (typeFilter !== "all" && m.member_type !== typeFilter) return false;
    return !search || m.name.toLowerCase().includes(search);
  });
  $("member-count").textContent = shown.length;

  $("member-rows").innerHTML = shown.map((m) => {
    const i = infoFor(m);
    const pctPaid = i.owed > 0 ? Math.min(100, Math.round((i.paid / i.owed) * 100)) : 100;
    const plan = i.parts === 1 ? "In full"
      : `${Math.min(i.partsPaid, i.parts)} of ${i.parts}<br><span class="sub">${money(i.installment)} each</span>`;
    const statusText = { paid: "Paid", partial: "Partial", unpaid: "Owes" }[i.status];
    const payLabel = i.parts === 1 ? "Mark paid" : `Pay part ${Math.min(i.partsPaid + 1, i.parts)}`;
    const owes = i.status !== "paid";
    return `
      <tr>
        <td><div class="name">${esc(m.name)}</div><div class="sub">${esc(m.email)}</div></td>
        <td><span class="tag ${m.member_type}">${typeName(m.member_type)}</span></td>
        <td>${money(i.paid)} <span class="sub">/ ${money(i.owed)}</span>
            <div class="mini-bar"><div style="width:${pctPaid}%"></div></div></td>
        <td>${plan}</td>
        <td><span class="pill ${i.status}">${statusText}</span></td>
        <td><div class="actions">
          ${owes ? `<button class="small" data-act="pay" data-id="${m.id}" title="Records ${money(i.nextAmount)}">${payLabel}</button>` : ""}
          ${owes ? `<button class="small outline" data-act="remind" data-id="${m.id}">Email</button>` : ""}
          ${owes && m.phone ? `<button class="small outline" data-act="text" data-id="${m.id}">Text</button>` : ""}
          ${i.paid > 0 ? `<button class="icon" data-act="undo" data-id="${m.id}" title="Undo last payment">↺</button>` : ""}
          <button class="icon" data-act="delete" data-id="${m.id}" title="Remove member">✕</button>
        </div></td>
      </tr>`;
  }).join("") || `<tr><td colspan="6" class="sub" style="text-align:center;padding:2rem">No members here.</td></tr>`;

  renderReport(total, collected, fullyPaid);
}

function renderReport(total, collected, fullyPaid) {
  $("report-date").textContent = "Date: " + new Date().toLocaleDateString();
  $("report-summary").textContent =
    `Collected ${money(collected)} of ${money(total)}. ${fullyPaid} of ${members.length} members paid in full.`;
  $("report-rows").innerHTML = members.map((m) => {
    const i = infoFor(m);
    const status = { paid: "Paid", partial: `Partial${i.parts > 1 ? ` (${i.partsPaid}/${i.parts})` : ""}`, unpaid: "Unpaid" }[i.status];
    return `<tr><td>${esc(m.name)}</td><td>${typeName(m.member_type)}</td><td>${esc(m.email)}</td><td>${money(i.owed)}</td>
            <td>${money(i.paid)}</td><td>${money(i.balance)}</td><td>${status}</td></tr>`;
  }).join("");
}

function updatePreview() {
  const amount = duesFor($("m-type").value);
  const parts = Number($("m-plan").value);
  $("m-preview").textContent = parts === 1
    ? `Owes ${money(amount)}`
    : `Owes ${money(amount)} · ${parts} × ${money(round2(amount / parts))}`;
}

/* ---------- Forms and buttons ---------- */

$("m-type").addEventListener("change", updatePreview);
$("m-plan").addEventListener("change", updatePreview);

$("settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("settings-msg");
  const active = Number($("s-active").value);
  const pnm = Number($("s-pnm").value);

  let { error } = await db.from("dues_settings").upsert({ active_amount: active, pnm_amount: pnm, updated_at: new Date().toISOString() });
  if (!error && $("s-apply").checked) {
    if (!confirm("Change the amount owed for everyone already on the list?")) return;
    const a = await db.from("dues_members").update({ amount_owed: active }).eq("member_type", "active");
    const b = await db.from("dues_members").update({ amount_owed: pnm }).eq("member_type", "pnm");
    error = a.error || b.error;
  }
  msg.className = error ? "msg" : "msg ok";
  msg.textContent = error ? error.message : "Saved ✓";
  $("s-apply").checked = false;
  loadData();
});

$("member-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const type = $("m-type").value;
  const { error } = await db.from("dues_members").insert({
    name: $("m-name").value.trim(),
    email: $("m-email").value.trim() || null,
    phone: $("m-phone").value.trim() || null,
    member_type: type,
    amount_owed: duesFor(type),
    plan_parts: Number($("m-plan").value),
  });
  if (error) { $("list-msg").textContent = error.message; return; }
  e.target.reset();
  $("list-msg").textContent = "";
  loadData();
});

$("search").addEventListener("input", render);
$("print-btn").addEventListener("click", () => window.print());
$("csv-btn").addEventListener("click", downloadCsv);

// Advisor report as a .csv file that opens in Excel or Google Sheets.
function downloadCsv() {
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["Name", "Type", "Email", "Phone", "Amount Owed", "Paid", "Balance",
                  "Payment Plan", "Parts Paid", "Status"];
  const rows = members.map((m) => {
    const i = infoFor(m);
    return [
      m.name, typeName(m.member_type), m.email, m.phone,
      i.owed.toFixed(2), i.paid.toFixed(2), i.balance.toFixed(2),
      i.parts === 1 ? "In full" : `${i.parts} payments`,
      i.parts === 1 ? "" : `${Math.min(i.partsPaid, i.parts)} of ${i.parts}`,
      { paid: "Paid", partial: "Partial", unpaid: "Unpaid" }[i.status],
    ];
  });
  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");

  // The "\uFEFF" at the start helps Excel read the file correctly.
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `dues-report-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function setupTabs(containerId, onPick) {
  $(containerId).addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab) return;
    $(containerId).querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    onPick(tab);
    render();
  });
}
setupTabs("status-tabs", (t) => (statusFilter = t.dataset.status));
setupTabs("type-tabs", (t) => (typeFilter = t.dataset.type));

$("member-rows").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const member = members.find((m) => m.id === btn.dataset.id);
  const i = infoFor(member);
  let error;

  if (btn.dataset.act === "pay") {
    ({ error } = await db.from("dues_payments").insert({ member_id: member.id, amount: i.nextAmount }));
  } else if (btn.dataset.act === "undo") {
    const last = payments.filter((p) => p.member_id === member.id).at(-1);
    ({ error } = await db.from("dues_payments").delete().eq("id", last.id));
  } else if (btn.dataset.act === "delete") {
    if (!confirm(`Remove ${member.name} and their payment history?`)) return;
    ({ error } = await db.from("dues_members").delete().eq("id", member.id));
  } else {
    sendReminder(member, i, btn.dataset.act === "text");
    return;
  }

  if (error) { $("list-msg").textContent = error.message; return; }
  loadData();
});

function sendReminder(member, i, asText) {
  const first = member.name.split(" ")[0];
  const amountLine = i.parts > 1
    ? `Your next payment plan installment is ${money(i.nextAmount)} (part ${i.partsPaid + 1} of ${i.parts}).`
    : `You have ${money(i.balance)} left to pay.`;
  const body = `Hi ${first}!\n\nFriendly reminder that chapter dues are still due. ${amountLine}\n\nLet me know if you have any questions.\n\nThank you!`;

  if (asText && member.phone) {
    location.href = `sms:${encodeURIComponent(member.phone)}?&body=${encodeURIComponent(body)}`;
  } else if (member.email) {
    location.href = `mailto:${encodeURIComponent(member.email)}?subject=${encodeURIComponent("Chapter dues reminder")}&body=${encodeURIComponent(body)}`;
  } else {
    $("list-msg").textContent = `Add an email or phone number for ${member.name} to send a reminder.`;
  }
}

showCorrectView();
