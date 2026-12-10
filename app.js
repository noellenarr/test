const db = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_KEY);

let members = [];   // rows from dues_members
let payments = [];  // rows from dues_payments

const $ = (id) => document.getElementById(id);
const money = (n) => "$" + Number(n).toFixed(2);
const round2 = (n) => Math.round(n * 100) / 100;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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
    ? await db.auth.signUp({ email, password })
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
  const [m, p] = await Promise.all([
    db.from("dues_members").select("*").order("name"),
    db.from("dues_payments").select("*").order("paid_at"),
  ]);
  if (m.error || p.error) {
    $("list-msg").textContent = "Could not load data: " + (m.error || p.error).message;
    return;
  }
  members = m.data;
  payments = p.data;
  render();
}

function paidFor(member) {
  return round2(payments
    .filter((p) => p.member_id === member.id)
    .reduce((sum, p) => sum + Number(p.amount), 0));
}

function infoFor(member) {
  const owed = Number(member.amount_owed);
  const paid = paidFor(member);
  const balance = round2(Math.max(owed - paid, 0));
  const parts = member.plan_parts;
  const partsPaid = payments.filter((p) => p.member_id === member.id).length;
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
  $("stat-paid").textContent = `${fullyPaid} / ${members.length}`;
  $("bar-fill").style.width = pct + "%";
  $("bar-label").textContent = `${pct}% collected · ${money(total - collected)} still owed`;

  // Member table
  const filter = $("filter").value;
  const rows = members
    .filter((m) => {
      const s = infoFor(m).status;
      return filter === "all" || (filter === "paid" ? s === "paid" : s !== "paid");
    })
    .map((m) => {
      const i = infoFor(m);
      const plan = i.parts === 1 ? "In full" : `${Math.min(i.partsPaid, i.parts)} of ${i.parts} parts<br><span class="sub">${money(i.installment)} each</span>`;
      const statusText = { paid: "Paid", partial: "Partly paid", unpaid: "Unpaid" }[i.status];
      const payLabel = i.parts === 1 ? "Mark paid" : `Pay part ${Math.min(i.partsPaid + 1, i.parts)} (${money(i.nextAmount)})`;
      return `
        <tr>
          <td>${esc(m.name)}<br><span class="sub">${esc(m.email)} ${esc(m.phone)}</span></td>
          <td>${money(i.owed)}</td>
          <td>${money(i.paid)}</td>
          <td>${plan}</td>
          <td><span class="pill ${i.status}">${statusText}</span></td>
          <td><div class="actions">
            ${i.status !== "paid" ? `<button class="small" data-act="pay" data-id="${m.id}">${payLabel}</button>` : ""}
            ${i.status !== "paid" ? `<button class="small secondary" data-act="remind" data-id="${m.id}">Send reminder</button>` : ""}
            ${i.status !== "paid" && m.phone ? `<button class="small secondary" data-act="text" data-id="${m.id}">Text</button>` : ""}
            ${i.paid > 0 ? `<button class="small secondary" data-act="undo" data-id="${m.id}">Undo</button>` : ""}
            <button class="small danger" data-act="delete" data-id="${m.id}">Remove</button>
          </div></td>
        </tr>`;
    });
  $("member-rows").innerHTML = rows.join("") ||
    `<tr><td colspan="6" class="center sub">No members yet. Add one above.</td></tr>`;

  renderReport(total, collected, fullyPaid);
}

function renderReport(total, collected, fullyPaid) {
  $("report-date").textContent = "Date: " + new Date().toLocaleDateString();
  $("report-summary").textContent =
    `Collected ${money(collected)} of ${money(total)}. ${fullyPaid} of ${members.length} members paid in full.`;
  $("report-rows").innerHTML = members.map((m) => {
    const i = infoFor(m);
    const status = { paid: "Paid", partial: `Partly paid${i.parts > 1 ? ` (${i.partsPaid}/${i.parts})` : ""}`, unpaid: "Unpaid" }[i.status];
    return `<tr><td>${esc(m.name)}</td><td>${esc(m.email)}</td><td>${money(i.owed)}</td>
            <td>${money(i.paid)}</td><td>${money(i.balance)}</td><td>${status}</td></tr>`;
  }).join("");
}

/* ---------- Buttons ---------- */

$("member-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error } = await db.from("dues_members").insert({
    name: $("m-name").value.trim(),
    email: $("m-email").value.trim() || null,
    phone: $("m-phone").value.trim() || null,
    amount_owed: Number($("m-amount").value),
    plan_parts: Number($("m-plan").value),
  });
  if (error) { $("list-msg").textContent = error.message; return; }
  e.target.reset();
  $("list-msg").textContent = "";
  loadData();
});

$("filter").addEventListener("change", render);
$("print-btn").addEventListener("click", () => window.print());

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
  } else if (btn.dataset.act === "remind") {
    sendReminder(member, i, false);
    return;
  } else if (btn.dataset.act === "text") {
    sendReminder(member, i, true);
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
  const body = `Hi ${first},\n\nThis is a friendly reminder that chapter dues are still due. ${amountLine}\n\nPlease reach out if you have any questions.\n\nThank you!`;

  // "Send reminder" uses email (or text if there is no email). "Text" always texts.
  if (member.email && !asText) {
    location.href = `mailto:${encodeURIComponent(member.email)}?subject=${encodeURIComponent("Chapter dues reminder")}&body=${encodeURIComponent(body)}`;
  } else if (member.phone) {
    location.href = `sms:${encodeURIComponent(member.phone)}?&body=${encodeURIComponent(body)}`;
  } else {
    $("list-msg").textContent = `Add an email or phone number for ${member.name} to send a reminder.`;
  }
}

db.auth.onAuthStateChange(() => {});
showCorrectView();
