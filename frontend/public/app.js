const views = [...document.querySelectorAll(".view")];
const navItems = [...document.querySelectorAll(".nav-item")];
const toast = document.getElementById("toast");
const helpDialog = document.getElementById("help-dialog");
const noticeDialog = document.getElementById("notice-dialog");

const navFor = {
  overview: "overview",
  integrations: "integrations",
  analytics: "analytics",
  inventory: "inventory",
  drafts: "drafts",
  scanner: "scanner",
  editor: "scanner",
  pricing: "scanner",
  publisher: "scanner",
  fulfillment: "overview",
};

function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    toast.hidden = true;
  }, 2400);
}

function showView(id) {
  const view = document.getElementById(id);
  if (!view) return;
  views.forEach((section) => section.classList.toggle("is-active", section.id === id));
  const activeNav = navFor[id];
  navItems.forEach((item) => {
    const on = item.dataset.nav === activeNav;
    item.classList.toggle("is-active", on);
    if (on) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  if (location.hash !== `#${id}`) history.replaceState(null, "", `#${id}`);
  document.querySelector(".main").scrollTop = 0;
}

navItems.forEach((item) => {
  item.addEventListener("click", () => showView(item.dataset.nav));
});

document.body.addEventListener("click", (event) => {
  const open = event.target.closest("[data-open]");
  if (open) {
    event.preventDefault();
    showView(open.dataset.open);
  }
});

document.querySelectorAll(".help").forEach((button) => {
  button.addEventListener("click", () => {
    const view = button.closest(".view");
    document.getElementById("help-title").textContent = view.dataset.title;
    document.getElementById("help-copy").textContent = view.querySelector(".page-header p").textContent;
    helpDialog.showModal();
  });
});

document.querySelectorAll(".notify").forEach((button) => {
  button.addEventListener("click", () => noticeDialog.showModal());
});

document.getElementById("help-close").addEventListener("click", () => helpDialog.close());
document.getElementById("notice-close").addEventListener("click", () => noticeDialog.close());

document.querySelectorAll(".table-row[data-open]").forEach((row) => {
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter") showView(row.dataset.open);
    if (event.key === " " && row.closest("#inventory-rows")) {
      event.preventDefault();
      document.querySelectorAll("#inventory-rows .table-row").forEach((item) => item.classList.remove("is-selected"));
      row.classList.add("is-selected");
    }
  });
});

document.querySelectorAll(".platform .connect").forEach((button) => {
  button.addEventListener("click", () => {
    const card = button.closest(".platform");
    const badge = card.querySelector("[data-status]");
    const name = card.dataset.platform;
    if (button.dataset.state === "manage") {
      showToast(`${name} connection is active.`);
      return;
    }
    card.classList.remove("is-failed");
    badge.className = "pill pill-green";
    badge.innerHTML = `<img src="/assets/dot-green.svg" alt="" width="6" height="6">Connected`;
    button.className = "btn connect";
    button.dataset.state = "manage";
    button.textContent = "Manage connection";
    showToast(`${name} is connected.`);
  });
});

document.querySelectorAll(".range").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".range").forEach((item) => item.classList.remove("is-active"));
    button.classList.add("is-active");
  });
});

const inventorySearch = document.getElementById("inventory-search");
const inventoryRows = [...document.querySelectorAll("#inventory-rows .table-row")];
const inventoryCount = document.getElementById("inventory-count");

function filterInventory() {
  const query = inventorySearch.value.trim().toLowerCase();
  const game = document.getElementById("filter-game").value;
  const price = document.getElementById("filter-price").value;
  let visible = 0;
  inventoryRows.forEach((row) => {
    const name = row.dataset.name.toLowerCase();
    const value = Number(row.children[3].textContent.replace(/[$,]/g, ""));
    const matchesQuery = name.includes(query);
    const matchesGame = game === "Pokémon"
      ? name.includes("pokémon")
      : game === "All games"
        ? true
        : true;
    const matchesPrice = price === "Under $500"
      ? value < 500
      : price === "$500 and up"
        ? value >= 500
        : true;
    const show = matchesQuery && matchesGame && matchesPrice;
    row.hidden = !show;
    if (show) visible += 1;
  });
  inventoryCount.textContent = `${visible} card${visible === 1 ? "" : "s"}`;
}

inventorySearch.addEventListener("input", filterInventory);
document.getElementById("filter-game").addEventListener("change", filterInventory);
document.getElementById("filter-price").addEventListener("change", filterInventory);
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    showView("inventory");
    inventorySearch.focus();
  }
});

function refreshDraftCount() {
  const count = document.querySelectorAll("#draft-list .draft").length;
  document.getElementById("draft-count").textContent = `${count} unpublished`;
}

document.getElementById("draft-list").addEventListener("click", (event) => {
  const button = event.target.closest(".delete-draft");
  if (!button) return;
  button.closest(".draft").remove();
  refreshDraftCount();
  showToast("Draft deleted.");
});

document.getElementById("editor-form").addEventListener("submit", (event) => {
  event.preventDefault();
  showToast("Draft saved.");
  showView("drafts");
});

document.querySelectorAll(".tag").forEach((tag) => {
  tag.addEventListener("click", () => tag.classList.toggle("is-on"));
});

const markets = [
  { name: "eBay", structure: "13.25% + $0.30", fee: (price) => price * 0.1325 + 0.3 },
  { name: "TCGplayer", structure: "10.25% + $2.50", fee: (price) => price * 0.1025 + 2.5 },
  { name: "CardMarket", structure: "5.00% flat fee", fee: (price) => price * 0.05 },
  { name: "Depop", structure: "10.00% flat fee", fee: (price) => price * 0.1 },
];

function money(value) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function renderFees() {
  const price = Number(document.getElementById("list-price").value) || 0;
  const shipping = Number(document.getElementById("ship-price").value) || 0;
  const cogs = Number(document.getElementById("cogs").value) || 0;
  const rows = markets.map((market) => {
    const fee = market.fee(price);
    const net = price + shipping - fee;
    const margin = price === 0 ? 0 : ((net - cogs) / price) * 100;
    return { ...market, fee, net, margin };
  });
  const best = rows.reduce((top, row) => (row.margin > top.margin ? row : top), rows[0]);
  const table = document.getElementById("fee-table");
  table.querySelectorAll(".table-row").forEach((row) => row.remove());
  rows.forEach((row) => {
    const line = document.createElement("div");
    line.className = "table-row fee-grid";
    const marginClass = row.name === best.name ? "margin best" : "margin";
    line.innerHTML = `<strong>${row.name}</strong><span style="color:var(--muted)">${row.structure}</span><span class="fee right">${money(row.fee)}</span><strong class="right">${money(row.net)}</strong><span class="${marginClass} right">${row.margin.toFixed(1)}%</span>`;
    table.append(line);
  });
  const bars = document.getElementById("margin-bars");
  const ranked = [...rows].sort((a, b) => b.margin - a.margin);
  bars.innerHTML = ranked.map((row) => {
    const width = Math.max(0, Math.min(100, row.margin));
    const tone = row.name === best.name ? "best" : "";
    return `<div class="bar"><span>${row.name}</span><div class="bar-track"><span class="${tone}" style="width:${width}%"></span></div><b>${Math.round(row.margin)}%</b></div>`;
  }).join("");
}

["list-price", "ship-price", "cogs"].forEach((id) => {
  document.getElementById(id).addEventListener("input", renderFees);
});
renderFees();

document.querySelectorAll(".channel").forEach((channel) => {
  channel.addEventListener("click", () => {
    const on = channel.classList.toggle("is-on");
    channel.setAttribute("aria-pressed", String(on));
    channel.querySelector(".check").textContent = on ? "✓" : "";
    const count = document.querySelectorAll(".channel.is-on").length;
    document.getElementById("publish-stores").textContent = `Publish to ${count} Selected Store${count === 1 ? "" : "s"}`;
  });
});

document.querySelector(".toggle").addEventListener("click", (event) => {
  const button = event.currentTarget;
  const on = button.classList.toggle("is-on");
  button.setAttribute("aria-pressed", String(on));
});

document.getElementById("publish-stores").addEventListener("click", () => {
  const count = document.querySelectorAll(".channel.is-on").length;
  showToast(`Published to ${count} store${count === 1 ? "" : "s"}.`);
});

document.getElementById("capture-now").addEventListener("click", () => {
  const bar = document.getElementById("scan-bar");
  const label = document.getElementById("scan-time");
  bar.style.width = "100%";
  label.textContent = "3.0s / 3s";
  window.setTimeout(() => showView("editor"), 700);
});

document.getElementById("upload-images").addEventListener("click", () => {
  showToast("Card images added. Review the recognized details.");
  showView("editor");
});

document.getElementById("print-slip").addEventListener("click", () => {
  showToast("Invoice pack-slip sent to the printer.");
});

document.getElementById("generate-label").addEventListener("click", () => {
  showToast("Shipping form generated for #39204-TCG.");
});

const start = location.hash.replace("#", "");
if (document.getElementById(start)) showView(start);
