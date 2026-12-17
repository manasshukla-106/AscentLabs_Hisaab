/* ==========================================================================
   HISAAB — Split expenses with your squad

   ==========================================================================
   Vanilla JS. Data saved in localStorage.
   - Groups: create / rename / delete (multi-group)
   - Members: add / delete
   - Expenses: add / edit / delete, equal split
   - Settle-up: fewest transactions (greedy)
   ========================================================================== */

const STORAGE_KEY_GROUPS = 'hisaab_groups';
const STORAGE_KEY_EXPENSES = 'hisaab_expenses';

let state = { groups: [], expenses: [], activeGroupId: null };
let pendingConfirm = null; // callback stored when confirm modal opens

/* ------------------------------------------------------------------ Helpers */
function $(sel, root = document) { return root.querySelector(sel); }
function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
function money(n) { return '₹' + Number(n || 0).toFixed(2); }
function newId() { return 'id_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
function now() { return new Date().toISOString(); }
function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
function hashColor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) { h = ((h << 5) - h) + str.charCodeAt(i); h |= 0; }
  const hues = [200, 260, 300, 330, 180, 280];
  return `hsla(${hues[Math.abs(h) % hues.length]}, 70%, 55%, 0.9)`;
}

/* ------------------------------------------------------------------ Toast */
function toast(msg, kind = 'ok') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = kind === 'bad' ? 'bad' : 'ok';
  el.classList.add('show');
  setTimeout(() => { el.classList.remove('show'); }, 3000);
}

/* ------------------------------------------------------------------ Modals */
function openOverlay(id) {
  const sel = id.startsWith('#') ? id : '#' + id;
  const el = $(sel);
  if (el) el.classList.add('open');
}
function closeOverlay(id) {
  const sel = id.startsWith('#') ? id : '#' + id;
  const el = $(sel);
  if (el) el.classList.remove('open');
}

function openConfirm(title, message, callback) {
  $('#confirmTitle').textContent = title;
  $('#confirmMsg').textContent = message;
  pendingConfirm = callback;
  openOverlay('#confirmOverlay');
}

/* ------------------------------------------------------------------ Storage */
function load() {
  try {
    const g = localStorage.getItem(STORAGE_KEY_GROUPS);
    const e = localStorage.getItem(STORAGE_KEY_EXPENSES);
    if (g) state.groups = JSON.parse(g);
    if (e) state.expenses = JSON.parse(e);
  } catch (err) {
    console.error('load error', err);
  }
  if (!Array.isArray(state.groups) || state.groups.length === 0) {
    state.groups = [{
      id: newId(), name: 'My Squad', icon: '🏠',
      createdAt: now(), updatedAt: now()
    }];
  }
  state.groups.forEach(g => { if (!g.members) g.members = []; });
  if (!state.activeGroupId || !state.groups.find(g => g.id === state.activeGroupId)) {
    state.activeGroupId = state.groups[0].id;
  }
}
function saveGroups() { localStorage.setItem(STORAGE_KEY_GROUPS, JSON.stringify(state.groups)); }
function saveExpenses() { localStorage.setItem(STORAGE_KEY_EXPENSES, JSON.stringify(state.expenses)); }

/* ------------------------------------------------------------------ Data ops */
function getActiveGroup() { return state.groups.find(g => g.id === state.activeGroupId); }

function createGroup(name, icon) {
  const group = { id: newId(), name: name.trim(), icon: icon || '🏠', members: [], createdAt: now(), updatedAt: now() };
  state.groups.push(group);
  state.activeGroupId = group.id;
  saveGroups();
  return group;
}
function updateGroup(id, updates) {
  const group = state.groups.find(g => g.id === id);
  if (!group) return false;
  Object.assign(group, updates, { updatedAt: now() });
  saveGroups();
  return true;
}
function deleteGroup(id) {
  state.groups = state.groups.filter(g => g.id !== id);
  state.expenses = state.expenses.filter(e => e.groupId !== id);
  if (state.activeGroupId === id) {
    state.activeGroupId = state.groups.length ? state.groups[0].id : null;
  }
  saveGroups(); saveExpenses();
}
function memberExistsInGroup(groupId, name) {
  const group = state.groups.find(g => g.id === groupId);
  if (!group) return false;
  return (group.members || []).some(m => m.name.toLowerCase() === name.trim().toLowerCase());
}
function addMemberToGroup(groupId, name) {
  const group = state.groups.find(g => g.id === groupId);
  if (!group) return null;
  if (!group.members) group.members = [];
  if (memberExistsInGroup(groupId, name)) return 'duplicate';
  const member = { id: newId(), name: name.trim(), joinedAt: now() };
  group.members.push(member);
  group.updatedAt = now();
  saveGroups();
  return member;
}
function deleteMemberFromGroup(groupId, memberId) {
  const group = state.groups.find(g => g.id === groupId);
  if (!group || !group.members) return false;
  group.members = group.members.filter(m => m.id !== memberId);
  group.updatedAt = now();
  saveGroups();
  return true;
}
function createExpense({ groupId, description, amount, payerId }) {
  const expense = { id: newId(), groupId, description: description.trim(), amount: Number(amount), payerId, createdAt: now(), updatedAt: now() };
  state.expenses.push(expense);
  saveExpenses();
  return expense;
}
function updateExpense(id, updates) {
  const expense = state.expenses.find(e => e.id === id);
  if (!expense) return false;
  Object.assign(expense, updates, { updatedAt: now() });
  saveExpenses();
  return true;
}
function deleteExpense(id) {
  state.expenses = state.expenses.filter(e => e.id !== id);
  saveExpenses();
}
function getExpensesForGroup(groupId) { return state.expenses.filter(e => e.groupId === groupId); }

/* ------------------------------------------------------------------ Balances & settle-up */
function computeBalances(groupId) {
  const group = state.groups.find(g => g.id === groupId);
  if (!group || !group.members || group.members.length === 0) {
    return { members: [], balances: {} };
  }
  const balances = {};
  group.members.forEach(m => { balances[m.id] = 0; });
  getExpensesForGroup(groupId).forEach(exp => {
    const share = exp.amount / group.members.length;
    if (balances[exp.payerId] !== undefined) balances[exp.payerId] += exp.amount;
    group.members.forEach(m => { balances[m.id] -= share; });
  });
  return { members: group.members, balances };
}

function computeSettlements(groupId) {
  const { members, balances } = computeBalances(groupId);
  const creditors = [], debtors = [];
  members.forEach(m => {
    const b = balances[m.id] || 0;
    if (b > 0.005) creditors.push({ id: m.id, name: m.name, amount: b });
    else if (b < -0.005) debtors.push({ id: m.id, name: m.name, amount: -b });
  });
  creditors.sort((a, b) => b.amount - a.amount);
  debtors.sort((a, b) => b.amount - a.amount);
  const transactions = [];
  let i = 0, j = 0;
  while (i < creditors.length && j < debtors.length) {
    const amount = Math.min(creditors[i].amount, debtors[j].amount);
    if (amount > 0.005) {
      transactions.push({ from: debtors[j].id, fromName: debtors[j].name, to: creditors[i].id, toName: creditors[i].name, amount });
    }
    creditors[i].amount -= amount;
    debtors[j].amount -= amount;
    if (creditors[i].amount < 0.005) i++;
    if (debtors[j].amount < 0.005) j++;
  }
  return { transactions, balances, members };
}

/* ------------------------------------------------------------------ Render */
function renderAll() {
  renderGroupsSidebar();
  renderActiveGroupHeader();
  renderMembers();
  renderStats();
  renderBalances();
  renderSettlements();
  renderExpenses();
  updatePayerDropdowns();
  updateSplitNote();
}

function renderGroupsSidebar() {
  const list = $('#groupsList');
  list.innerHTML = '';
  state.groups.forEach(g => {
    const active = g.id === state.activeGroupId;
    const memberCount = (g.members && g.members.length) || 0;
    const item = document.createElement('div');
    item.className = 'group-item' + (active ? ' active' : '');
    item.innerHTML = `
      <div class="group-ico">${escapeHtml(g.icon)}</div>
      <div style="flex:1;min-width:0">
        <div class="gname" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</div>
        <div class="gmeta">${memberCount} member${memberCount !== 1 ? 's' : ''}</div>
      </div>`;
    item.addEventListener('click', () => {
      state.activeGroupId = g.id;
      renderAll();
    });
    list.appendChild(item);
  });
}

function renderActiveGroupHeader() {
  const group = getActiveGroup();
  if (!group) return;
  $('#activeGroupName').textContent = group.name;
  $('#activeGroupSub').textContent = `${(group.members && group.members.length) || 0} members · equal split`;
}

function renderMembers() {
  const list = $('#membersList');
  const group = getActiveGroup();
  list.innerHTML = '';
  if (!group || !group.members || group.members.length === 0) {
    list.innerHTML = '<div class="empty"><div class="big">🙂</div><p style="font-size:13px">No members yet. Add someone to get started.</p></div>';
    return;
  }
  group.members.forEach(m => {
    const el = document.createElement('div');
    el.className = 'member';
    el.innerHTML = `
      <div class="avatar" style="background:${hashColor(m.name)}">${escapeHtml(m.name.charAt(0).toUpperCase())}</div>
      <div class="mname" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</div>`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn del';
    btn.title = 'Remove member';
    btn.setAttribute('aria-label', 'Remove ' + m.name);
    btn.textContent = '×';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleRemoveMember(m.id);
    });
    el.appendChild(btn);
    list.appendChild(el);
  });
}

function renderStats() {
  const group = getActiveGroup();
  if (!group) return;
  const expenses = getExpensesForGroup(group.id);
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const { transactions } = computeSettlements(group.id);
  $('#statTotal').textContent = money(total);
  $('#statTotalSub').textContent = `across ${expenses.length} expense${expenses.length !== 1 ? 's' : ''}`;
  $('#statMembers').textContent = (group.members && group.members.length) || 0;
  $('#statExpenses').textContent = expenses.length;
  $('#statSettle').textContent = transactions.length;
}

function renderBalances() {
  const list = $('#balancesList');
  const group = getActiveGroup();
  if (!group) return;
  list.innerHTML = '';
  if (!group.members || group.members.length === 0) {
    list.innerHTML = '<div class="empty"><div class="big">🤝</div><p style="font-size:13px">Add members to see balances.</p></div>';
    return;
  }
  const { balances, members } = computeBalances(group.id);
  // max for bar scaling
  let maxAbs = 0;
  members.forEach(m => { maxAbs = Math.max(maxAbs, Math.abs(balances[m.id] || 0)); });
  members.forEach(m => {
    const b = balances[m.id] || 0;
    let status, pill;
    if (b > 0.005) { status = 'pos'; pill = '<span class="pill pill-get">gets back</span>'; }
    else if (b < -0.005) { status = 'neg'; pill = '<span class="pill pill-owes">owes</span>'; }
    else { status = 'zero'; pill = '<span class="pill pill-set">settled</span>'; }
    const pct = maxAbs > 0 ? Math.min(100, Math.abs(b) / maxAbs * 100) : 0;
    const barColor = status === 'pos' ? 'var(--green)' : status === 'neg' ? 'var(--red)' : 'var(--muted)';
    const el = document.createElement('div');
    el.className = 'bal';
    el.innerHTML = `
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:8px">${escapeHtml(m.name)} ${pill}</div>
        <div class="bar"><i style="width:${pct}%;background:${barColor}"></i></div>
      </div>
      <div class="amt ${status}">${money(Math.abs(b))}</div>`;
    list.appendChild(el);
  });
}

function renderSettlements() {
  const list = $('#settleList');
  list.innerHTML = '';
  const group = getActiveGroup();
  if (!group || !group.members || group.members.length === 0) {
    list.innerHTML = '<div class="empty" style="padding:16px 12px"><div class="big">🙂</div><p style="font-size:13px">Add members to see settlements.</p></div>';
    return;
  }
  const { transactions } = computeSettlements(group.id);
  if (transactions.length === 0) {
    list.innerHTML = '<div class="settle-row" style="justify-content:center;color:var(--green)"><span>✨ Everyone is settled up!</span></div>';
    return;
  }
  transactions.forEach(t => {
    const el = document.createElement('div');
    el.className = 'settle-row';
    el.innerHTML = `
      <span style="flex:1;min-width:0">${escapeHtml(t.fromName)}</span>
      <span class="arr">→</span>
      <span style="flex:1;min-width:0">${escapeHtml(t.toName)}</span>
      <div class="amt">${money(t.amount)}</div>`;
    list.appendChild(el);
  });
}

function renderExpenses() {
  const list = $('#expensesList');
  const group = getActiveGroup();
  if (!group) return;
  list.innerHTML = '';
  let expenses = getExpensesForGroup(group.id);

  const q = ($('#expenseSearch') || {}).value || '';
  if (q.trim()) {
    const term = q.toLowerCase();
    expenses = expenses.filter(e => e.description.toLowerCase().includes(term));
  }

  const sort = ($('#expenseSort') || {}).value || 'new';
  if (sort === 'new') expenses = [...expenses].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  else if (sort === 'old') expenses = [...expenses].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  else if (sort === 'high') expenses = [...expenses].sort((a, b) => b.amount - a.amount);
  else if (sort === 'low') expenses = [...expenses].sort((a, b) => a.amount - b.amount);

  if (expenses.length === 0) {
    const hasAny = getExpensesForGroup(group.id).length > 0;
    list.innerHTML = `<div class="empty"><div class="big">${hasAny ? '🔍' : '📭'}</div><p style="font-size:13px">${hasAny ? 'No expenses match your search.' : 'No expenses yet. Log your first one above!'}</p></div>`;
    return;
  }

  const payerName = (id) => {
    const mem = (group.members || []).find(x => x.id === id);
    return mem ? escapeHtml(mem.name) : 'Unknown';
  };

  expenses.forEach(exp => {
    const el = document.createElement('div');
    el.className = 'exp';
    const share = (exp.amount / ((group.members && group.members.length) || 1)).toFixed(2);
    el.innerHTML = `
      <div class="eico">💸</div>
      <div style="flex:1;min-width:0">
        <div class="desc" title="${escapeHtml(exp.description)}">${escapeHtml(exp.description)}</div>
        <div class="meta">
          <span>Paid by <b>${payerName(exp.payerId)}</b></span>
          <span style="margin-left:10px">÷ ${(group.members && group.members.length) || 1} = ₹${share} each</span>
          <span style="margin-left:10px">${formatDate(exp.createdAt)}</span>
        </div>
      </div>
      <div class="amt">${money(exp.amount)}</div>`;
    const actions = document.createElement('div');
    actions.className = 'exp-actions';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'icon-btn btn-edit-exp';
    editBtn.title = 'Edit';
    editBtn.dataset.expId = exp.id;
    editBtn.textContent = '✎';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del btn-del-exp';
    delBtn.title = 'Delete';
    delBtn.dataset.expId = exp.id;
    delBtn.textContent = '🗑';
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    el.appendChild(actions);
    list.appendChild(el);
  });
}

function updatePayerDropdowns() {
  const group = getActiveGroup();
  ['#expPayer', '#editPayer'].forEach(selId => {
    const sel = $(selId);
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML = '';
    if (group && group.members) {
      group.members.forEach(m => {
        const o = document.createElement('option');
        o.value = m.id;
        o.textContent = m.name;
        sel.appendChild(o);
      });
    }
    if (current && [...sel.options].some(o => o.value === current)) sel.value = current;
  });
}

function updateSplitNote() {
  const note = $('#splitNote');
  const group = getActiveGroup();
  if (!note) return;
  if (!group || !group.members || group.members.length === 0) {
    note.style.display = 'flex';
    note.innerHTML = '💡 Add members to this group, then log who paid. Expenses split equally.';
  } else {
    note.style.display = 'none';
  }
}

/* ------------------------------------------------------------------ Handlers */
function handleCreateGroup(e) {
  e.preventDefault();
  const name = $('#groupNameInput').value;
  const err = $('#errGroupName');
  if (!name.trim()) { err.style.display = 'block'; $('#groupNameInput').focus(); return false; }
  err.style.display = 'none';
  createGroup(name, $('#groupIconInput').value || '🏠');
  $('#groupForm').reset();
  closeOverlay('#groupOverlay');
  renderAll();
  toast('Group created');
  return false;
}

function handleRenameGroup(e) {
  e.preventDefault();
  const id = $('#groupIdInput').value;
  const name = $('#groupNameInput').value;
  const icon = $('#groupIconInput').value;
  const err = $('#errGroupName');
  if (!name.trim()) { err.style.display = 'block'; $('#groupNameInput').focus(); return false; }
  err.style.display = 'none';
  updateGroup(id, { name: name.trim(), icon: icon || '🏠' });
  $('#groupForm').reset();
  closeOverlay('#groupOverlay');
  renderAll();
  toast('Group updated');
  return false;
}

function handleDeleteGroup() {
  const group = getActiveGroup();
  if (!group) return;
  openConfirm('Delete group?',
    `"${group.name}" and all its expenses will be removed. This can't be undone.`,
    () => {
      deleteGroup(group.id);
      renderAll();
      toast('Group deleted');
    });
}

function handleAddMember(e) {
  e.preventDefault();
  const group = getActiveGroup();
  if (!group) return false;
  const name = $('#memberNameInput').value;
  const err = $('#errMemberName');
  const errDup = $('#errMemberDup');
  if (!name.trim()) { err.style.display = 'block'; errDup.style.display = 'none'; $('#memberNameInput').focus(); return false; }
  if (memberExistsInGroup(group.id, name)) { errDup.style.display = 'block'; err.style.display = 'none'; $('#memberNameInput').focus(); return false; }
  err.style.display = 'none';
  errDup.style.display = 'none';
  addMemberToGroup(group.id, name);
  $('#memberForm').reset();
  closeOverlay('#memberOverlay');
  renderAll();
  toast('Member added');
  return false;
}

function handleRemoveMember(memberId) {
  const group = getActiveGroup();
  if (!group) return;
  const member = (group.members || []).find(m => m.id === memberId);
  if (!member) return;
  if (getExpensesForGroup(group.id).length > 0) {
    toast('Cannot remove member — this group has expenses logged.', 'bad');
    return;
  }
  openConfirm('Remove member?',
    `Remove "${member.name}" from "${group.name}"?`,
    () => {
      deleteMemberFromGroup(group.id, memberId);
      renderAll();
      toast('Member removed');
    });
}

function handleEditExpense(expenseId) {
  const expense = state.expenses.find(e => e.id === expenseId);
  if (!expense) return;
  $('#editIdInput').value = expense.id;
  $('#editDesc').value = expense.description;
  $('#editAmount').value = expense.amount;
  $('#editPayer').value = expense.payerId;
  $('#errEditDesc').style.display = 'none';
  $('#errEditAmount').style.display = 'none';
  $('#editForm').onsubmit = (e) => {
    e.preventDefault();
    const desc = $('#editDesc').value;
    const amount = $('#editAmount').value;
    const payer = $('#editPayer').value;
    const errD = $('#errEditDesc');
    const errA = $('#errEditAmount');
    let ok = true;
    if (!desc.trim()) { errD.style.display = 'block'; ok = false; } else errD.style.display = 'none';
    if (!amount || Number(amount) <= 0) { errA.style.display = 'block'; ok = false; } else errA.style.display = 'none';
    if (!ok) return false;
    updateExpense(expense.id, { description: desc.trim(), amount: Number(amount), payerId: payer });
    closeOverlay('#editOverlay');
    renderAll();
    toast('Expense updated');
    return false;
  };
  openOverlay('#editOverlay');
}

function handleDeleteExpense(expenseId) {
  const expense = state.expenses.find(e => e.id === expenseId);
  if (!expense) return;
  openConfirm('Delete expense?',
    `"${expense.description}" (${money(expense.amount)}) will be removed.`,
    () => {
      deleteExpense(expenseId);
      renderAll();
      toast('Expense deleted');
    });
}

/* ------------------------------------------------------------------ Init */
document.addEventListener('DOMContentLoaded', () => {
  load();

  // ---- New Group button ----
  $('#newGroupBtn').addEventListener('click', () => {
    $('#groupForm').reset();
    $('#errGroupName').style.display = 'none';
    $('#groupModalTitle').textContent = 'New Group';
    $('#groupSubmitBtn').textContent = 'Create Group';
    $('#groupForm').onsubmit = handleCreateGroup;
    openOverlay('#groupOverlay');
    $('#groupNameInput').focus();
  });

  // ---- Edit / delete group ----
  $('#editGroupBtn').addEventListener('click', () => {
    const group = getActiveGroup();
    if (!group) return;
    $('#groupIdInput').value = group.id;
    $('#groupNameInput').value = group.name;
    $('#groupIconInput').value = group.icon;
    $('#errGroupName').style.display = 'none';
    $('#groupModalTitle').textContent = 'Rename Group';
    $('#groupSubmitBtn').textContent = 'Save Changes';
    $('#groupForm').onsubmit = handleRenameGroup;
    openOverlay('#groupOverlay');
    $('#groupNameInput').focus();
  });

  $('#deleteGroupBtn').addEventListener('click', handleDeleteGroup);

  // ---- Add Member button ----
  $('#addMemberBtn').addEventListener('click', () => {
    $('#memberForm').reset();
    $('#errMemberName').style.display = 'none';
    $('#errMemberDup').style.display = 'none';
    $('#memberForm').onsubmit = handleAddMember;
    openOverlay('#memberOverlay');
    $('#memberNameInput').focus();
  });

  // ---- Expense form ----
  $('#expenseForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const group = getActiveGroup();
    if (!group || !group.members || group.members.length === 0) {
      toast('Add at least one member first', 'bad');
      return;
    }
    const desc = $('#expDesc').value;
    const amount = $('#expAmount').value;
    const payer = $('#expPayer').value;
    let ok = true;
    if (!desc.trim()) { $('#errDesc').style.display = 'block'; ok = false; } else { $('#errDesc').style.display = 'none'; }
    if (!amount || Number(amount) <= 0) { $('#errAmount').style.display = 'block'; ok = false; } else { $('#errAmount').style.display = 'none'; }
    if (!payer) { $('#errPayer').style.display = 'block'; ok = false; } else { $('#errPayer').style.display = 'none'; }
    if (!ok) return;
    createExpense({ groupId: group.id, description: desc, amount: Number(amount), payerId: payer });
    $('#expenseForm').reset();
    renderAll();
    toast('Expense added');
  });

  // ---- Search / sort ----
  $('#expenseSearch').addEventListener('input', renderExpenses);
  $('#expenseSort').addEventListener('change', renderExpenses);

  // ---- Cancel buttons (data-close) ----
  $$('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      closeOverlay(btn.getAttribute('data-close'));
    });
  });

  // ---- Confirm Yes button ----
  $('#confirmYesBtn').addEventListener('click', () => {
    closeOverlay('#confirmOverlay');
    if (typeof pendingConfirm === 'function') {
      const cb = pendingConfirm;
      pendingConfirm = null;
      cb();
    }
  });

  // ---- Expense edit/delete (delegated, survives re-renders) ----
  $('#expensesList').addEventListener('click', (e) => {
    const editBtn = e.target.closest('.btn-edit-exp');
    if (editBtn) { handleEditExpense(editBtn.dataset.expId); return; }
    const delBtn = e.target.closest('.btn-del-exp');
    if (delBtn) { handleDeleteExpense(delBtn.dataset.expId); return; }
  });

  // ---- Backdrop click to close any modal ----
  $$('.overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeOverlay('#' + overlay.id);
    });
  });

  // ---- Escape to close any modal ----
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $$('.overlay.open').forEach(o => o.classList.remove('open'));
    }
  });

  renderAll();
});
