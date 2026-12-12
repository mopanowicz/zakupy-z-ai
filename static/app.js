"use strict";

(() => {
  // --- Application State ---
  const state = {
    lists: [],
    locations: [],
    articles: [],
    articleVariants: [],
    selections: {}, // { [listIdStr]: number[] }
    selectionVariants: {}, // { [listIdStr]: { [articleIdStr]: variantId } }
    shops: [],
    shelves: [],
    articleShelves: {}, // { [shopIdStr]: { [articleIdStr]: shelfId } }
    activeListId: null,
    activeLocationId: null,
    activeView: "lists", // 'lists' | 'shops'
  };

  const shopsUi = {
    activeShopId: null,
    activeShelfId: null,
    searchQuery: "",
    filterMode: "all", // 'all' | 'assigned' | 'unassigned'
  };

  let notesSaveTimer = null;
  let notesDirty = false;
  let notesDirtyListId = null;

  // Drag state
  let dragContext = null; // { type: 'location' | 'article' | 'list' | 'shop' | 'shelf' | 'shelf-article', id: number, name?: string }

  // --- DOM References ---
  const elBtnViewLists = document.getElementById("btn-view-lists");
  const elBtnViewShops = document.getElementById("btn-view-shops");
  const elListsBar = document.getElementById("lists-bar");
  const elShopsTopbarHint = document.getElementById("shops-topbar-hint");
  const elBtnBackToLists = document.getElementById("btn-back-to-lists");

  const elListTabs = document.getElementById("list-tabs");
  const elBtnNewList = document.getElementById("btn-new-list");
  const elBtnEmptyNewList = document.getElementById("btn-empty-new-list");
  const elBtnManageLists = document.getElementById("btn-manage-lists");

  const elWorkspace = document.getElementById("workspace");
  const elWorkspaceEmpty = document.getElementById("workspace-empty");
  const elShopsWorkspace = document.getElementById("shops-workspace");

  const elLocationsCount = document.getElementById("locations-count");
  const elFormAddLocation = document.getElementById("form-add-location");
  const elInputNewLocation = document.getElementById("input-new-location");
  const elLocationsList = document.getElementById("locations-list");

  const elArticlesCount = document.getElementById("articles-count");
  const elActiveLocationSubtitle = document.getElementById("active-location-subtitle");
  const elFormAddArticle = document.getElementById("form-add-article");
  const elInputNewArticle = document.getElementById("input-new-article");
  const elBtnAddArticle = document.getElementById("btn-add-article");
  const elArticlesList = document.getElementById("articles-list");

  const elSelectedCount = document.getElementById("selected-count");
  const elSelectedSubtitle = document.getElementById("selected-subtitle");
  const elBtnClearSelections = document.getElementById("btn-clear-selections");
  const elSelectListShop = document.getElementById("select-list-shop");
  const elBtnOpenShopsInline = document.getElementById("btn-open-shops-inline");
  const elSelectedList = document.getElementById("selected-list");

  const elNotesStatus = document.getElementById("notes-status");
  const elExtraNotes = document.getElementById("extra-notes");

  const elShopsCount = document.getElementById("shops-count");
  const elFormAddShop = document.getElementById("form-add-shop");
  const elInputNewShop = document.getElementById("input-new-shop");
  const elShopsList = document.getElementById("shops-list");
  const elShelvesCount = document.getElementById("shelves-count");
  const elActiveShopSubtitle = document.getElementById("active-shop-subtitle");
  const elFormAddShelf = document.getElementById("form-add-shelf");
  const elInputNewShelf = document.getElementById("input-new-shelf");
  const elBtnAddShelf = document.getElementById("btn-add-shelf");
  const elShelvesList = document.getElementById("shelves-list");
  const elShelfArticlesCount = document.getElementById("shelf-articles-count");
  const elActiveShelfSubtitle = document.getElementById("active-shelf-subtitle");
  const elInputFilterShelfArticles = document.getElementById("input-filter-shelf-articles");
  const elShelfArticlesFilterTabs = document.getElementById("shelf-articles-filter-tabs");
  const elShelfArticlesList = document.getElementById("shelf-articles-list");

  const elModalBackdrop = document.getElementById("modal-backdrop");
  const elModalTitle = document.getElementById("modal-title");
  const elModalBody = document.getElementById("modal-body");
  const elModalFooter = document.getElementById("modal-footer");
  const elModalClose = document.getElementById("modal-close");

  const elToastContainer = document.getElementById("toast-container");

  // --- Helpers ---
  async function api(path, options = {}) {
    const fetchOpts = {
      method: options.method || "GET",
      headers: { Accept: "application/json" },
    };
    if (options.body !== undefined) {
      fetchOpts.headers["Content-Type"] = "application/json";
      fetchOpts.body = JSON.stringify(options.body);
    }

    const res = await fetch(path, fetchOpts);
    if (res.status === 204) {
      return null;
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: text };
      }
    }
    if (!res.ok) {
      const msg = (data && data.error) || `Błąd serwera (${res.status})`;
      throw new Error(msg);
    }
    return data;
  }

  function showToast(message, isError = false) {
    const toast = document.createElement("div");
    toast.className = isError ? "toast error" : "toast";
    toast.textContent = message;
    elToastContainer.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 3200);
  }

  function createSvgIcon(pathD, width = 14, height = 14) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const paths = Array.isArray(pathD) ? pathD : [pathD];
    for (const d of paths) {
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  const ICONS = {
    grip: ["M9 5h.01", "M9 12h.01", "M9 19h.01", "M15 5h.01", "M15 12h.01", "M15 19h.01"],
    up: "M18 15l-6-6-6 6",
    down: "M6 9l6 6 6-6",
    edit: ["M12 20h9", "M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"],
    trash: ["M3 6h18", "M8 6V4h8v2", "M19 6l-1 14H6L5 6", "M10 11v6", "M14 11v6"],
    copy: ["M9 9h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z", "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"],
    merge: ["M8 6l4-4 4 4", "M12 2v10.3a4 4 0 0 1-1.17 2.83L4 22", "M20 22l-5-5"],
  };

  function getActiveList() {
    return state.lists.find((l) => l.id === state.activeListId) || null;
  }

  function getActiveLocation() {
    return state.locations.find((loc) => loc.id === state.activeLocationId) || null;
  }

  function getSelectedSet(listId = state.activeListId) {
    if (listId == null) return new Set();
    const arr = state.selections[String(listId)] || [];
    return new Set(arr);
  }

  function getArticlesForLocation(locationId) {
    return state.articles.filter((a) => a.location_id === locationId);
  }

  function getVariantsForArticle(articleId) {
    return state.articleVariants.filter((v) => v.article_id === articleId);
  }

  function getVariantById(variantId) {
    if (variantId == null) return null;
    return state.articleVariants.find((v) => v.id === variantId) || null;
  }

  function getSelectedVariantId(articleId, listId = state.activeListId) {
    if (listId == null) return null;
    const map = state.selectionVariants[String(listId)] || {};
    const val = map[String(articleId)];
    return val != null ? val : null;
  }

  function getShopById(shopId) {
    if (shopId == null) return null;
    return state.shops.find((s) => s.id === shopId) || null;
  }

  function getShelvesForShop(shopId) {
    if (shopId == null) return [];
    return state.shelves.filter((sh) => sh.shop_id === shopId);
  }

  function getShelfMapForShop(shopId) {
    if (shopId == null) return {};
    return state.articleShelves[String(shopId)] || {};
  }

  function getArticleShelfId(shopId, articleId) {
    const map = getShelfMapForShop(shopId);
    const val = map[String(articleId)];
    return val != null ? val : null;
  }

  function saveUiPrefs() {
    try {
      if (state.activeListId != null) {
        localStorage.setItem("zakupy.activeListId", String(state.activeListId));
      } else {
        localStorage.removeItem("zakupy.activeListId");
      }
      if (state.activeLocationId != null) {
        localStorage.setItem("zakupy.activeLocationId", String(state.activeLocationId));
      } else {
        localStorage.removeItem("zakupy.activeLocationId");
      }
    } catch {
      // ignore storage errors
    }
  }

  function loadUiPrefs() {
    try {
      const listId = Number(localStorage.getItem("zakupy.activeListId"));
      const locId = Number(localStorage.getItem("zakupy.activeLocationId"));
      return {
        listId: Number.isFinite(listId) && listId > 0 ? listId : null,
        locId: Number.isFinite(locId) && locId > 0 ? locId : null,
      };
    } catch {
      return { listId: null, locId: null };
    }
  }

  function setNotesStatus(mode, text) {
    elNotesStatus.className = "save-status" + (mode ? ` ${mode}` : "");
    elNotesStatus.textContent = text;
  }

  // --- Data Loading ---
  async function refreshState({ preserveSelection = true } = {}) {
    const data = await api("/api/state");
    state.lists = data.lists || [];
    state.locations = data.locations || [];
    state.articles = data.articles || [];
    state.articleVariants = data.article_variants || [];
    state.selections = data.selections || {};
    state.selectionVariants = data.selection_variants || {};
    state.shops = data.shops || [];
    state.shelves = data.shelves || [];
    state.articleShelves = data.article_shelves || {};

    if (!preserveSelection) {
      const prefs = loadUiPrefs();
      state.activeListId = prefs.listId;
      state.activeLocationId = prefs.locId;
    }

    if (!state.lists.some((l) => l.id === state.activeListId)) {
      state.activeListId = state.lists.length > 0 ? state.lists[0].id : null;
    }
    if (!state.locations.some((loc) => loc.id === state.activeLocationId)) {
      state.activeLocationId = state.locations.length > 0 ? state.locations[0].id : null;
    }

    syncShopsUiSelection();
    saveUiPrefs();
    renderAll();
  }

  function syncShopsUiSelection() {
    if (!state.shops.some((s) => s.id === shopsUi.activeShopId)) {
      shopsUi.activeShopId = state.shops.length > 0 ? state.shops[0].id : null;
    }
    const shopShelves = getShelvesForShop(shopsUi.activeShopId);
    if (!shopShelves.some((sh) => sh.id === shopsUi.activeShelfId)) {
      shopsUi.activeShelfId = shopShelves.length > 0 ? shopShelves[0].id : null;
    }
  }

  // --- Notes Auto-Save ---
  async function flushPendingNotes() {
    if (notesSaveTimer !== null) {
      window.clearTimeout(notesSaveTimer);
      notesSaveTimer = null;
    }
    if (!notesDirty || notesDirtyListId == null) {
      return;
    }
    const targetListId = notesDirtyListId;
    const textValue = elExtraNotes.value;
    notesDirty = false;
    notesDirtyListId = null;

    if (!state.lists.some((l) => l.id === targetListId)) {
      return;
    }

    setNotesStatus("saving", "Zapisywanie…");
    try {
      const updated = await api(`/api/lists/${targetListId}`, {
        method: "PATCH",
        body: { extra_notes: textValue },
      });
      const idx = state.lists.findIndex((l) => l.id === targetListId);
      if (idx !== -1) {
        state.lists[idx] = updated;
      }
      setNotesStatus("", "Zapisano");
    } catch (err) {
      setNotesStatus("error", "Błąd zapisu");
      showToast(err.message, true);
    }
  }

  function scheduleNotesSave() {
    if (state.activeListId == null) return;
    notesDirty = true;
    notesDirtyListId = state.activeListId;
    setNotesStatus("saving", "Zapisywanie…");
    if (notesSaveTimer !== null) {
      window.clearTimeout(notesSaveTimer);
    }
    notesSaveTimer = window.setTimeout(() => {
      flushPendingNotes();
    }, 450);
  }

  // --- Rendering ---
  function renderAll() {
    const isShopsView = state.activeView === "shops";

    elBtnViewLists.classList.toggle("active", !isShopsView);
    elBtnViewLists.setAttribute("aria-pressed", !isShopsView ? "true" : "false");
    elBtnViewShops.classList.toggle("active", isShopsView);
    elBtnViewShops.setAttribute("aria-pressed", isShopsView ? "true" : "false");

    elListsBar.classList.toggle("hidden", isShopsView);
    elShopsTopbarHint.classList.toggle("hidden", !isShopsView);

    if (isShopsView) {
      elWorkspace.classList.add("hidden");
      elWorkspaceEmpty.classList.add("hidden");
      elShopsWorkspace.classList.remove("hidden");
      renderShopsWorkspace();
      return;
    }

    elShopsWorkspace.classList.add("hidden");
    renderListTabs();

    const activeList = getActiveList();
    if (!activeList) {
      elWorkspace.classList.add("hidden");
      elWorkspaceEmpty.classList.remove("hidden");
      return;
    }
    elWorkspaceEmpty.classList.add("hidden");
    elWorkspace.classList.remove("hidden");

    renderLocationsColumn();
    renderArticlesColumn();
    renderSelectedColumn();
    renderNotesColumn();
  }

  async function setActiveView(view, { shopId = null } = {}) {
    if (view === "shops") {
      await flushPendingNotes();
      if (shopId != null && getShopById(shopId)) {
        shopsUi.activeShopId = shopId;
      } else {
        const activeList = getActiveList();
        if (activeList && activeList.shop_id != null && getShopById(activeList.shop_id)) {
          shopsUi.activeShopId = activeList.shop_id;
        }
      }
      syncShopsUiSelection();
    }
    state.activeView = view;
    renderAll();
  }

  function renderListTabs() {
    elListTabs.textContent = "";
    for (const list of state.lists) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.draggable = true;
      btn.dataset.listId = String(list.id);
      const isActive = list.id === state.activeListId;
      btn.className = "list-tab" + (isActive ? " active" : "");
      btn.setAttribute("aria-selected", isActive ? "true" : "false");

      const nameSpan = document.createElement("span");
      nameSpan.textContent = list.name;
      btn.appendChild(nameSpan);

      const selCount = (state.selections[String(list.id)] || []).length;
      const badge = document.createElement("span");
      badge.className = "tab-badge";
      badge.textContent = String(selCount);
      btn.appendChild(badge);

      btn.addEventListener("click", async () => {
        if (list.id === state.activeListId) return;
        await flushPendingNotes();
        state.activeListId = list.id;
        saveUiPrefs();
        renderAll();
      });

      // Drag & drop reorder for list tabs
      btn.addEventListener("dragstart", (e) => {
        dragContext = { type: "list", id: list.id };
        btn.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(list.id));
      });
      btn.addEventListener("dragend", () => {
        btn.classList.remove("dragging");
        dragContext = null;
        for (const el of elListTabs.querySelectorAll(".drag-over")) {
          el.classList.remove("drag-over");
        }
      });
      btn.addEventListener("dragover", (e) => {
        if (!dragContext || dragContext.type !== "list" || dragContext.id === list.id) return;
        e.preventDefault();
        btn.classList.add("drag-over");
      });
      btn.addEventListener("dragleave", () => {
        btn.classList.remove("drag-over");
      });
      btn.addEventListener("drop", async (e) => {
        e.preventDefault();
        btn.classList.remove("drag-over");
        if (!dragContext || dragContext.type !== "list" || dragContext.id === list.id) return;
        const ids = state.lists.map((l) => l.id);
        const fromIdx = ids.indexOf(dragContext.id);
        const toIdx = ids.indexOf(list.id);
        if (fromIdx === -1 || toIdx === -1) return;
        ids.splice(fromIdx, 1);
        ids.splice(toIdx, 0, dragContext.id);
        await reorderLists(ids);
      });

      elListTabs.appendChild(btn);
    }

    elBtnManageLists.disabled = state.lists.length === 0;
  }

  function renderLocationsColumn() {
    elLocationsCount.textContent = String(state.locations.length);
    elLocationsList.textContent = "";

    if (state.locations.length === 0) {
      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Brak lokalizacji w domu";
      const desc = document.createElement("div");
      desc.textContent = "Dodaj pierwsze miejsce powyżej, aby katalogować artykuły.";
      const hint = document.createElement("div");
      hint.className = "col-empty-hint";
      hint.textContent = "Przykłady: Szafka nad zlewem, Spiżarka, Lodówka, Zamrażarka, Na zamrażarce";
      empty.append(title, desc, hint);
      elLocationsList.appendChild(empty);
      return;
    }

    const selectedSet = getSelectedSet();

    state.locations.forEach((loc, index) => {
      const locArticles = getArticlesForLocation(loc.id);
      const checkedInLoc = locArticles.filter((a) => selectedSet.has(a.id)).length;
      const isSelected = loc.id === state.activeLocationId;

      const row = document.createElement("div");
      row.className = "row-item location-row" + (isSelected ? " selected" : "");
      row.role = "option";
      row.tabIndex = 0;
      row.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.draggable = true;
      row.dataset.locationId = String(loc.id);

      const handle = document.createElement("span");
      handle.className = "drag-handle";
      handle.title = "Przeciągnij, aby zmienić kolejność";
      handle.appendChild(createSvgIcon(ICONS.grip, 14, 14));

      const main = document.createElement("div");
      main.className = "location-main";

      const nameEl = document.createElement("span");
      nameEl.className = "location-name";
      nameEl.textContent = loc.name;
      nameEl.title = loc.name;

      const statsEl = document.createElement("span");
      statsEl.className = "location-stats" + (checkedInLoc > 0 ? " has-checked" : "");
      statsEl.textContent = `${checkedInLoc}/${locArticles.length}`;
      statsEl.title = `Zaznaczonych: ${checkedInLoc} z ${locArticles.length}`;

      main.append(nameEl, statsEl);

      const actions = document.createElement("div");
      actions.className = "row-actions";

      const btnUp = document.createElement("button");
      btnUp.type = "button";
      btnUp.className = "icon-btn";
      btnUp.title = "Przesuń w górę";
      btnUp.setAttribute("aria-label", `Przesuń lokalizację ${loc.name} w górę`);
      btnUp.disabled = index === 0;
      btnUp.appendChild(createSvgIcon(ICONS.up, 13, 13));
      btnUp.addEventListener("click", (e) => {
        e.stopPropagation();
        moveLocation(index, -1);
      });

      const btnDown = document.createElement("button");
      btnDown.type = "button";
      btnDown.className = "icon-btn";
      btnDown.title = "Przesuń w dół";
      btnDown.setAttribute("aria-label", `Przesuń lokalizację ${loc.name} w dół`);
      btnDown.disabled = index === state.locations.length - 1;
      btnDown.appendChild(createSvgIcon(ICONS.down, 13, 13));
      btnDown.addEventListener("click", (e) => {
        e.stopPropagation();
        moveLocation(index, 1);
      });

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "icon-btn";
      btnEdit.title = "Edytuj nazwę lokalizacji";
      btnEdit.setAttribute("aria-label", `Edytuj lokalizację ${loc.name}`);
      btnEdit.appendChild(createSvgIcon(ICONS.edit, 13, 13));
      btnEdit.addEventListener("click", (e) => {
        e.stopPropagation();
        openEditLocationModal(loc);
      });

      const btnDelete = document.createElement("button");
      btnDelete.type = "button";
      btnDelete.className = "icon-btn danger";
      btnDelete.title = "Usuń lokalizację";
      btnDelete.setAttribute("aria-label", `Usuń lokalizację ${loc.name}`);
      btnDelete.appendChild(createSvgIcon(ICONS.trash, 13, 13));
      btnDelete.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteLocationModal(loc, locArticles.length);
      });

      actions.append(btnUp, btnDown, btnEdit, btnDelete);
      row.append(handle, main, actions);

      const selectLocation = () => {
        if (state.activeLocationId === loc.id) return;
        state.activeLocationId = loc.id;
        saveUiPrefs();
        renderLocationsColumn();
        renderArticlesColumn();
      };

      row.addEventListener("click", selectLocation);
      row.addEventListener("keydown", (e) => {
        if (e.target !== row) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectLocation();
        }
      });

      // Drag & drop reorder
      attachRowDragHandlers(row, "location", loc.id, async (fromId, toId, insertAfter) => {
        const ids = state.locations.map((l) => l.id);
        const reordered = reorderIdArray(ids, fromId, toId, insertAfter);
        if (reordered) {
          await reorderLocations(reordered);
        }
      });

      elLocationsList.appendChild(row);
    });
  }

  function renderArticlesColumn() {
    const activeLoc = getActiveLocation();
    elArticlesList.textContent = "";

    if (!activeLoc) {
      elArticlesCount.textContent = "0";
      elActiveLocationSubtitle.textContent = "Wybierz lub utwórz lokalizację po lewej";
      elInputNewArticle.disabled = true;
      elBtnAddArticle.disabled = true;

      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Brak wybranej lokalizacji";
      const desc = document.createElement("div");
      desc.textContent = "Dodaj lub kliknij lokalizację w pierwszej kolumnie, aby zarządzać jej artykułami.";
      empty.append(title, desc);
      elArticlesList.appendChild(empty);
      return;
    }

    elInputNewArticle.disabled = false;
    elBtnAddArticle.disabled = false;
    elActiveLocationSubtitle.textContent = `Lokalizacja: ${activeLoc.name}`;

    const articles = getArticlesForLocation(activeLoc.id);
    elArticlesCount.textContent = String(articles.length);

    if (articles.length === 0) {
      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = `Brak artykułów w „${activeLoc.name}”`;
      const desc = document.createElement("div");
      desc.textContent = "Wpisz nazwę artykułu powyżej i naciśnij Enter, aby dodać go do tej lokalizacji.";
      empty.append(title, desc);
      elArticlesList.appendChild(empty);
      return;
    }

    const selectedSet = getSelectedSet();

    articles.forEach((article, index) => {
      const isChecked = selectedSet.has(article.id);
      const variants = getVariantsForArticle(article.id);
      const selectedVariantId = isChecked ? getSelectedVariantId(article.id) : null;
      const hasVariants = variants.length > 0;

      const row = document.createElement("div");
      row.className =
        "row-item article-row" +
        (isChecked ? " checked" : "") +
        (hasVariants ? " has-variants" : "");
      row.draggable = true;
      row.dataset.articleId = String(article.id);

      const handle = document.createElement("span");
      handle.className = "drag-handle";
      handle.title = "Przeciągnij, aby zmienić kolejność";
      handle.appendChild(createSvgIcon(ICONS.grip, 14, 14));

      const label = document.createElement("label");
      label.className = "article-label";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "article-checkbox";
      checkbox.checked = isChecked;
      checkbox.addEventListener("change", () => {
        toggleArticleSelection(article.id, checkbox.checked);
      });

      const nameSpan = document.createElement("span");
      nameSpan.className = "article-name";
      nameSpan.textContent = article.name;

      label.append(checkbox, nameSpan);

      const actions = document.createElement("div");
      actions.className = "row-actions";

      const btnUp = document.createElement("button");
      btnUp.type = "button";
      btnUp.className = "icon-btn";
      btnUp.title = "Przesuń w górę";
      btnUp.setAttribute("aria-label", `Przesuń artykuł ${article.name} w górę`);
      btnUp.disabled = index === 0;
      btnUp.appendChild(createSvgIcon(ICONS.up, 13, 13));
      btnUp.addEventListener("click", () => moveArticle(activeLoc.id, index, -1));

      const btnDown = document.createElement("button");
      btnDown.type = "button";
      btnDown.className = "icon-btn";
      btnDown.title = "Przesuń w dół";
      btnDown.setAttribute("aria-label", `Przesuń artykuł ${article.name} w dół`);
      btnDown.disabled = index === articles.length - 1;
      btnDown.appendChild(createSvgIcon(ICONS.down, 13, 13));
      btnDown.addEventListener("click", () => moveArticle(activeLoc.id, index, 1));

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "icon-btn";
      btnEdit.title = "Edytuj artykuł";
      btnEdit.setAttribute("aria-label", `Edytuj artykuł ${article.name}`);
      btnEdit.appendChild(createSvgIcon(ICONS.edit, 13, 13));
      btnEdit.addEventListener("click", () => openEditArticleModal(article));

      const btnDelete = document.createElement("button");
      btnDelete.type = "button";
      btnDelete.className = "icon-btn danger";
      btnDelete.title = "Usuń artykuł";
      btnDelete.setAttribute("aria-label", `Usuń artykuł ${article.name}`);
      btnDelete.appendChild(createSvgIcon(ICONS.trash, 13, 13));
      btnDelete.addEventListener("click", () => openDeleteArticleModal(article));

      actions.append(btnUp, btnDown, btnEdit, btnDelete);

      if (hasVariants) {
        const mainLine = document.createElement("div");
        mainLine.className = "article-row-main";
        mainLine.append(handle, label, actions);

        const pillsWrap = document.createElement("div");
        pillsWrap.className = "variant-pills";
        pillsWrap.setAttribute("role", "group");
        pillsWrap.setAttribute("aria-label", `Warianty dla ${article.name}`);

        for (const variant of variants) {
          const isActiveVar = isChecked && selectedVariantId === variant.id;
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "variant-pill" + (isActiveVar ? " active" : "");
          pill.textContent = variant.label;
          pill.setAttribute("aria-pressed", isActiveVar ? "true" : "false");
          pill.title = isActiveVar
            ? `Odznacz wariant „${variant.label}”`
            : `Zaznacz „${article.name}” z wariantem „${variant.label}”`;
          pill.addEventListener("click", (e) => {
            e.stopPropagation();
            selectArticleVariant(article.id, isActiveVar ? null : variant.id);
          });
          pillsWrap.appendChild(pill);
        }

        row.append(mainLine, pillsWrap);
      } else {
        row.append(handle, label, actions);
      }

      attachRowDragHandlers(row, "article", article.id, async (fromId, toId, insertAfter) => {
        const ids = articles.map((a) => a.id);
        const reordered = reorderIdArray(ids, fromId, toId, insertAfter);
        if (reordered) {
          await reorderArticles(activeLoc.id, reordered);
        }
      });

      elArticlesList.appendChild(row);
    });
  }

  function renderSelectedColumn() {
    const activeList = getActiveList();
    const selectedSet = getSelectedSet();
    const activeShop = activeList ? getShopById(activeList.shop_id) : null;
    elSelectedList.textContent = "";

    // Populate shop selector dropdown
    elSelectListShop.textContent = "";
    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = "Bez sklepu (wg domu)";
    elSelectListShop.appendChild(defaultOpt);
    for (const shop of state.shops) {
      const opt = document.createElement("option");
      opt.value = String(shop.id);
      opt.textContent = shop.name;
      elSelectListShop.appendChild(opt);
    }
    elSelectListShop.value = activeShop ? String(activeShop.id) : "";
    elSelectListShop.disabled = !activeList;

    // Collect checked articles in canonical home-location -> article order
    const checkedByLocation = [];
    const checkedFlat = [];
    let totalChecked = 0;

    for (const loc of state.locations) {
      const checkedArticles = getArticlesForLocation(loc.id).filter((a) =>
        selectedSet.has(a.id)
      );
      if (checkedArticles.length > 0) {
        checkedByLocation.push({ location: loc, articles: checkedArticles });
        for (const art of checkedArticles) {
          checkedFlat.push(art);
        }
        totalChecked += checkedArticles.length;
      }
    }

    elSelectedCount.textContent = String(totalChecked);
    elBtnClearSelections.disabled = totalChecked === 0;
    if (!activeList) {
      elSelectedSubtitle.textContent = "Podsumowanie ze wszystkich lokalizacji";
    } else if (activeShop) {
      elSelectedSubtitle.textContent = `Lista: ${activeList.name} · wg półek: ${activeShop.name}`;
    } else {
      elSelectedSubtitle.textContent = `Lista: ${activeList.name} · ze wszystkich lokalizacji`;
    }

    if (totalChecked === 0) {
      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Nic jeszcze nie zaznaczono";
      const desc = document.createElement("div");
      desc.textContent =
        "Zaznacz checkboxy przy artykułach w środkowej kolumnie — tutaj pojawi się pełna lista do kupienia.";
      empty.append(title, desc);
      elSelectedList.appendChild(empty);
      return;
    }

    const appendSummaryGroup = (titleText, articles, extraClass = "") => {
      const section = document.createElement("div");
      section.className = "summary-group" + (extraClass ? ` ${extraClass}` : "");

      const title = document.createElement("h3");
      title.className = "summary-group-title";
      title.textContent = titleText;

      const ul = document.createElement("ul");
      ul.className = "summary-items";

      for (const art of articles) {
        const li = document.createElement("li");
        li.className = "summary-item";
        const bullet = document.createElement("span");
        bullet.className = "summary-bullet";
        bullet.setAttribute("aria-hidden", "true");
        const text = document.createElement("span");
        text.textContent = art.name;
        li.append(bullet, text);

        const variantId = getSelectedVariantId(art.id);
        const variant = getVariantById(variantId);
        if (variant) {
          const tag = document.createElement("span");
          tag.className = "summary-variant-tag";
          tag.textContent = variant.label;
          li.appendChild(tag);
        }

        ul.appendChild(li);
      }

      section.append(title, ul);
      elSelectedList.appendChild(section);
    };

    if (!activeShop) {
      for (const group of checkedByLocation) {
        appendSummaryGroup(group.location.name, group.articles);
      }
      return;
    }

    // Shop selected: sort assigned articles by shop shelves order first, then unassigned by home location
    const shopShelves = getShelvesForShop(activeShop.id);
    const validShelfIds = new Set(shopShelves.map((sh) => sh.id));
    const shelfMap = getShelfMapForShop(activeShop.id);

    const byShelfId = new Map();
    for (const sh of shopShelves) {
      byShelfId.set(sh.id, []);
    }
    const unassignedArticleIds = new Set();

    for (const art of checkedFlat) {
      const assignedShelfId = shelfMap[String(art.id)];
      if (assignedShelfId != null && validShelfIds.has(assignedShelfId)) {
        byShelfId.get(assignedShelfId).push(art);
      } else {
        unassignedArticleIds.add(art.id);
      }
    }

    let renderedShelfGroups = 0;
    for (const sh of shopShelves) {
      const shelfArticles = byShelfId.get(sh.id);
      if (shelfArticles && shelfArticles.length > 0) {
        appendSummaryGroup(sh.name, shelfArticles);
        renderedShelfGroups += 1;
      }
    }

    if (unassignedArticleIds.size > 0) {
      if (renderedShelfGroups > 0) {
        const divider = document.createElement("div");
        divider.className = "summary-divider";
        divider.textContent = "Bez przypisanej półki";
        elSelectedList.appendChild(divider);
      }
      for (const group of checkedByLocation) {
        const remaining = group.articles.filter((a) => unassignedArticleIds.has(a.id));
        if (remaining.length > 0) {
          appendSummaryGroup(
            group.location.name,
            remaining,
            renderedShelfGroups > 0 ? "summary-group-unassigned" : ""
          );
        }
      }
    }
  }

  function renderNotesColumn() {
    const activeList = getActiveList();
    if (!activeList) {
      elExtraNotes.value = "";
      elExtraNotes.disabled = true;
      return;
    }
    elExtraNotes.disabled = false;
    if (!notesDirty || notesDirtyListId !== activeList.id) {
      elExtraNotes.value = activeList.extra_notes || "";
      setNotesStatus("", "Zapisano");
    }
  }

  // --- Drag & Drop Helpers ---
  function reorderIdArray(ids, fromId, toId, insertAfter) {
    if (fromId === toId) return null;
    const next = [...ids];
    const fromIdx = next.indexOf(fromId);
    if (fromIdx === -1) return null;
    next.splice(fromIdx, 1);
    let toIdx = next.indexOf(toId);
    if (toIdx === -1) return null;
    if (insertAfter) toIdx += 1;
    next.splice(toIdx, 0, fromId);
    if (next.every((v, i) => v === ids[i])) return null;
    return next;
  }

  function attachRowDragHandlers(rowEl, type, id, onDropReorder) {
    rowEl.addEventListener("dragstart", (e) => {
      dragContext = { type, id };
      rowEl.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(id));
    });

    rowEl.addEventListener("dragend", () => {
      rowEl.classList.remove("dragging");
      dragContext = null;
      document
        .querySelectorAll(".drag-over-top, .drag-over-bottom")
        .forEach((el) => el.classList.remove("drag-over-top", "drag-over-bottom"));
    });

    rowEl.addEventListener("dragover", (e) => {
      if (!dragContext || dragContext.type !== type || dragContext.id === id) return;
      e.preventDefault();
      const rect = rowEl.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      rowEl.classList.toggle("drag-over-bottom", after);
      rowEl.classList.toggle("drag-over-top", !after);
    });

    rowEl.addEventListener("dragleave", () => {
      rowEl.classList.remove("drag-over-top", "drag-over-bottom");
    });

    rowEl.addEventListener("drop", async (e) => {
      e.preventDefault();
      const rect = rowEl.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      rowEl.classList.remove("drag-over-top", "drag-over-bottom");
      if (!dragContext || dragContext.type !== type || dragContext.id === id) return;
      await onDropReorder(dragContext.id, id, after);
    });
  }

  // --- Mutations ---
  async function createLocation(name) {
    try {
      const created = await api("/api/locations", {
        method: "POST",
        body: { name },
      });
      state.activeLocationId = created.id;
      await refreshState();
      elInputNewLocation.value = "";
      elInputNewArticle.focus();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function moveLocation(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= state.locations.length) return;
    const ids = state.locations.map((l) => l.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await reorderLocations(ids);
  }

  async function reorderLocations(ids) {
    try {
      await api("/api/locations/reorder", {
        method: "POST",
        body: { ids },
      });
      await refreshState();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function createArticle(locationId, name) {
    try {
      await api("/api/articles", {
        method: "POST",
        body: { location_id: locationId, name },
      });
      elInputNewArticle.value = "";
      await refreshState();
      elInputNewArticle.focus();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function moveArticle(locationId, index, delta) {
    const articles = getArticlesForLocation(locationId);
    const target = index + delta;
    if (target < 0 || target >= articles.length) return;
    const ids = articles.map((a) => a.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await reorderArticles(locationId, ids);
  }

  async function reorderArticles(locationId, ids) {
    try {
      await api("/api/articles/reorder", {
        method: "POST",
        body: { location_id: locationId, ids },
      });
      await refreshState();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function toggleArticleSelection(articleId, checked) {
    const listId = state.activeListId;
    if (listId == null) return;

    // Optimistic local update for crisp checkbox responsiveness
    const key = String(listId);
    const prev = [...(state.selections[key] || [])];
    const prevVars = { ...(state.selectionVariants[key] || {}) };
    const nextSet = new Set(prev);
    const nextVars = { ...prevVars };
    if (checked) {
      nextSet.add(articleId);
    } else {
      nextSet.delete(articleId);
      delete nextVars[String(articleId)];
    }
    state.selections[key] = Array.from(nextSet);
    state.selectionVariants[key] = nextVars;
    renderListTabs();
    renderLocationsColumn();
    renderArticlesColumn();
    renderSelectedColumn();

    try {
      await api(`/api/lists/${listId}/selections/toggle`, {
        method: "POST",
        body: { article_id: articleId, checked },
      });
    } catch (err) {
      state.selections[key] = prev;
      state.selectionVariants[key] = prevVars;
      renderAll();
      showToast(err.message, true);
    }
  }

  async function selectArticleVariant(articleId, variantId) {
    const listId = state.activeListId;
    if (listId == null) return;

    const key = String(listId);
    const prev = [...(state.selections[key] || [])];
    const prevVars = { ...(state.selectionVariants[key] || {}) };
    const nextSet = new Set(prev);
    const nextVars = { ...prevVars };

    nextSet.add(articleId);
    if (variantId == null) {
      delete nextVars[String(articleId)];
    } else {
      nextVars[String(articleId)] = variantId;
    }

    state.selections[key] = Array.from(nextSet);
    state.selectionVariants[key] = nextVars;
    renderListTabs();
    renderLocationsColumn();
    renderArticlesColumn();
    renderSelectedColumn();

    try {
      await api(`/api/lists/${listId}/selections/toggle`, {
        method: "POST",
        body: { article_id: articleId, checked: true, variant_id: variantId },
      });
    } catch (err) {
      state.selections[key] = prev;
      state.selectionVariants[key] = prevVars;
      renderAll();
      showToast(err.message, true);
    }
  }

  async function reorderLists(ids) {
    try {
      await api("/api/lists/reorder", {
        method: "POST",
        body: { ids },
      });
      await refreshState();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function updateActiveListShop(shopId) {
    const activeList = getActiveList();
    if (!activeList) return;
    try {
      const updated = await api(`/api/lists/${activeList.id}`, {
        method: "PATCH",
        body: { shop_id: shopId },
      });
      const idx = state.lists.findIndex((l) => l.id === activeList.id);
      if (idx !== -1) {
        state.lists[idx] = updated;
      }
      renderSelectedColumn();
    } catch (err) {
      renderSelectedColumn();
      showToast(err.message, true);
    }
  }

  // --- Shops & Shelves Mutations ---
  async function createShop(name) {
    try {
      const created = await api("/api/shops", {
        method: "POST",
        body: { name },
      });
      shopsUi.activeShopId = created.id;
      shopsUi.activeShelfId = null;
      elInputNewShop.value = "";
      await refreshState();
      elInputNewShelf.focus();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function moveShop(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= state.shops.length) return;
    const ids = state.shops.map((s) => s.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await reorderShops(ids);
  }

  async function reorderShops(ids) {
    try {
      await api("/api/shops/reorder", {
        method: "POST",
        body: { ids },
      });
      await refreshState();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function createShelf(shopId, name) {
    try {
      const created = await api("/api/shelves", {
        method: "POST",
        body: { shop_id: shopId, name },
      });
      shopsUi.activeShelfId = created.id;
      elInputNewShelf.value = "";
      await refreshState();
      elInputNewShelf.focus();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function moveShelf(shopId, index, delta) {
    const shelves = getShelvesForShop(shopId);
    const target = index + delta;
    if (target < 0 || target >= shelves.length) return;
    const ids = shelves.map((sh) => sh.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await reorderShelves(shopId, ids);
  }

  async function reorderShelves(shopId, ids) {
    try {
      await api("/api/shelves/reorder", {
        method: "POST",
        body: { shop_id: shopId, ids },
      });
      await refreshState();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function setArticleShelf(articleId, shopId, shelfId, { toastMessage = null } = {}) {
    const shopKey = String(shopId);
    const prevMap = { ...(state.articleShelves[shopKey] || {}) };
    const nextMap = { ...prevMap };
    if (shelfId == null) {
      delete nextMap[String(articleId)];
    } else {
      nextMap[String(articleId)] = shelfId;
    }
    state.articleShelves[shopKey] = nextMap;
    if (state.activeView === "shops") {
      renderShelvesPane();
      renderShelfArticlesPane();
    } else {
      renderSelectedColumn();
    }

    try {
      await api(`/api/articles/${articleId}/shelf`, {
        method: "POST",
        body: { shop_id: shopId, shelf_id: shelfId },
      });
      if (toastMessage) {
        showToast(toastMessage);
      }
    } catch (err) {
      state.articleShelves[shopKey] = prevMap;
      renderAll();
      showToast(err.message, true);
    }
  }

  // --- Inline Rename Helper ---
  function startInlineRename(row, nameEl, currentName, onCommit) {
    if (row.dataset.editing === "1") return;
    row.dataset.editing = "1";
    const wasDraggable = row.draggable;
    row.draggable = false;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "inline-edit-input";
    input.maxLength = 200;
    input.value = currentName;

    nameEl.replaceWith(input);
    input.focus();
    input.select();

    let finished = false;
    const finish = async (save) => {
      if (finished) return;
      finished = true;
      row.dataset.editing = "";
      row.draggable = wasDraggable;

      const nextName = input.value.trim();
      if (!save || !nextName || nextName === currentName) {
        if (save && !nextName) {
          showToast("Nazwa nie może być pusta.", true);
        }
        input.replaceWith(nameEl);
        return;
      }

      try {
        await onCommit(nextName);
      } catch (err) {
        input.replaceWith(nameEl);
        showToast(err.message, true);
      }
    };

    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("dblclick", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => {
      finish(true);
    });
  }

  // --- Full-screen Shops & Shelves Editor ---
  function renderShopsWorkspace() {
    syncShopsUiSelection();
    renderShopsPane();
    renderShelvesPane();
    renderShelfArticlesPane();
  }

  function renderShopsPane() {
    elShopsCount.textContent = String(state.shops.length);
    elShopsList.textContent = "";

    if (state.shops.length === 0) {
      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Brak sklepów";
      const desc = document.createElement("div");
      desc.textContent = "Dodaj pierwszy sklep powyżej, aby zdefiniować jego półki.";
      empty.append(title, desc);
      elShopsList.appendChild(empty);
      return;
    }

    state.shops.forEach((shop, index) => {
      const shopShelves = getShelvesForShop(shop.id);
      const isSelected = shop.id === shopsUi.activeShopId;

      const row = document.createElement("div");
      row.className = "row-item location-row" + (isSelected ? " selected" : "");
      row.role = "option";
      row.tabIndex = 0;
      row.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.draggable = true;
      row.dataset.shopId = String(shop.id);

      const handle = document.createElement("span");
      handle.className = "drag-handle";
      handle.title = "Przeciągnij, aby zmienić kolejność";
      handle.appendChild(createSvgIcon(ICONS.grip, 14, 14));

      const main = document.createElement("div");
      main.className = "location-main";

      const nameEl = document.createElement("span");
      nameEl.className = "location-name";
      nameEl.textContent = shop.name;
      nameEl.title = `${shop.name} (dwuklik edytuje nazwę)`;

      const triggerRenameShop = () => {
        startInlineRename(row, nameEl, shop.name, async (newName) => {
          await api(`/api/shops/${shop.id}`, {
            method: "PATCH",
            body: { name: newName },
          });
          await refreshState();
        });
      };

      nameEl.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        triggerRenameShop();
      });

      const statsEl = document.createElement("span");
      statsEl.className = "location-stats";
      statsEl.textContent = String(shopShelves.length);
      statsEl.title = `Liczba półek: ${shopShelves.length}`;

      main.append(nameEl, statsEl);

      const actions = document.createElement("div");
      actions.className = "row-actions";

      const btnUp = document.createElement("button");
      btnUp.type = "button";
      btnUp.className = "icon-btn";
      btnUp.title = "Przesuń w górę";
      btnUp.setAttribute("aria-label", `Przesuń sklep ${shop.name} w górę`);
      btnUp.disabled = index === 0;
      btnUp.appendChild(createSvgIcon(ICONS.up, 13, 13));
      btnUp.addEventListener("click", (e) => {
        e.stopPropagation();
        moveShop(index, -1);
      });

      const btnDown = document.createElement("button");
      btnDown.type = "button";
      btnDown.className = "icon-btn";
      btnDown.title = "Przesuń w dół";
      btnDown.setAttribute("aria-label", `Przesuń sklep ${shop.name} w dół`);
      btnDown.disabled = index === state.shops.length - 1;
      btnDown.appendChild(createSvgIcon(ICONS.down, 13, 13));
      btnDown.addEventListener("click", (e) => {
        e.stopPropagation();
        moveShop(index, 1);
      });

      const btnClone = document.createElement("button");
      btnClone.type = "button";
      btnClone.className = "icon-btn";
      btnClone.title = "Sklonuj sklep (półki i przypisania)";
      btnClone.setAttribute("aria-label", `Sklonuj sklep ${shop.name}`);
      btnClone.appendChild(createSvgIcon(ICONS.copy, 13, 13));
      btnClone.addEventListener("click", (e) => {
        e.stopPropagation();
        openCloneShopModal(shop, shopShelves.length);
      });

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "icon-btn";
      btnEdit.title = "Zmień nazwę sklepu (inline)";
      btnEdit.setAttribute("aria-label", `Edytuj sklep ${shop.name}`);
      btnEdit.appendChild(createSvgIcon(ICONS.edit, 13, 13));
      btnEdit.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerRenameShop();
      });

      const btnDelete = document.createElement("button");
      btnDelete.type = "button";
      btnDelete.className = "icon-btn danger";
      btnDelete.title = "Usuń sklep";
      btnDelete.setAttribute("aria-label", `Usuń sklep ${shop.name}`);
      btnDelete.appendChild(createSvgIcon(ICONS.trash, 13, 13));
      btnDelete.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteShopModal(shop, shopShelves.length);
      });

      actions.append(btnUp, btnDown, btnClone, btnEdit, btnDelete);
      row.append(handle, main, actions);

      const selectShop = () => {
        if (row.dataset.editing === "1") return;
        if (shopsUi.activeShopId === shop.id) return;
        shopsUi.activeShopId = shop.id;
        shopsUi.activeShelfId = null;
        renderShopsWorkspace();
      };

      row.addEventListener("click", selectShop);
      row.addEventListener("keydown", (e) => {
        if (e.target !== row) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectShop();
        }
      });

      attachRowDragHandlers(row, "shop", shop.id, async (fromId, toId, insertAfter) => {
        const ids = state.shops.map((s) => s.id);
        const reordered = reorderIdArray(ids, fromId, toId, insertAfter);
        if (reordered) {
          await reorderShops(reordered);
        }
      });

      elShopsList.appendChild(row);
    });
  }

  function renderShelvesPane() {
    const activeShop = getShopById(shopsUi.activeShopId);
    elShelvesList.textContent = "";

    if (!activeShop) {
      elShelvesCount.textContent = "0";
      elActiveShopSubtitle.textContent = "Wybierz lub dodaj sklep po lewej";
      elInputNewShelf.disabled = true;
      elBtnAddShelf.disabled = true;

      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Brak wybranego sklepu";
      const desc = document.createElement("div");
      desc.textContent = "Dodaj sklep po lewej stronie, aby utworzyć listę jego półek.";
      empty.append(title, desc);
      elShelvesList.appendChild(empty);
      return;
    }

    elInputNewShelf.disabled = false;
    elBtnAddShelf.disabled = false;
    elActiveShopSubtitle.textContent = `Sklep: ${activeShop.name} · kolejność przejścia przez sklep`;

    const shelves = getShelvesForShop(activeShop.id);
    elShelvesCount.textContent = String(shelves.length);

    if (shelves.length === 0) {
      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = `Brak półek w „${activeShop.name}”`;
      const desc = document.createElement("div");
      desc.textContent = "Dodaj półki w kolejności, w jakiej przechodzisz przez sklep.";
      empty.append(title, desc);
      elShelvesList.appendChild(empty);
      return;
    }

    const shelfMap = getShelfMapForShop(activeShop.id);
    const assignedCounts = new Map();
    for (const shelfId of Object.values(shelfMap)) {
      assignedCounts.set(shelfId, (assignedCounts.get(shelfId) || 0) + 1);
    }

    shelves.forEach((shelf, index) => {
      const isSelected = shelf.id === shopsUi.activeShelfId;
      const assignedCount = assignedCounts.get(shelf.id) || 0;

      const row = document.createElement("div");
      row.className = "row-item location-row" + (isSelected ? " selected" : "");
      row.role = "option";
      row.tabIndex = 0;
      row.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.draggable = true;
      row.dataset.shelfId = String(shelf.id);

      const handle = document.createElement("span");
      handle.className = "drag-handle";
      handle.title = "Przeciągnij, aby zmienić kolejność półek";
      handle.appendChild(createSvgIcon(ICONS.grip, 14, 14));

      const main = document.createElement("div");
      main.className = "location-main";

      const ordinal = document.createElement("span");
      ordinal.className = "shelf-ordinal";
      ordinal.textContent = String(index + 1);

      const nameEl = document.createElement("span");
      nameEl.className = "location-name";
      nameEl.textContent = shelf.name;
      nameEl.title = `${shelf.name} (dwuklik edytuje nazwę)`;

      const triggerRenameShelf = () => {
        startInlineRename(row, nameEl, shelf.name, async (newName) => {
          await api(`/api/shelves/${shelf.id}`, {
            method: "PATCH",
            body: { name: newName },
          });
          await refreshState();
        });
      };

      nameEl.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        triggerRenameShelf();
      });

      const statsEl = document.createElement("span");
      statsEl.className = "location-stats" + (assignedCount > 0 ? " has-checked" : "");
      statsEl.textContent = String(assignedCount);
      statsEl.title = `Przypisanych artykułów: ${assignedCount}`;

      main.append(ordinal, nameEl, statsEl);

      const actions = document.createElement("div");
      actions.className = "row-actions";

      const btnUp = document.createElement("button");
      btnUp.type = "button";
      btnUp.className = "icon-btn";
      btnUp.title = "Przesuń półkę w górę";
      btnUp.setAttribute("aria-label", `Przesuń półkę ${shelf.name} w górę`);
      btnUp.disabled = index === 0;
      btnUp.appendChild(createSvgIcon(ICONS.up, 13, 13));
      btnUp.addEventListener("click", (e) => {
        e.stopPropagation();
        moveShelf(activeShop.id, index, -1);
      });

      const btnDown = document.createElement("button");
      btnDown.type = "button";
      btnDown.className = "icon-btn";
      btnDown.title = "Przesuń półkę w dół";
      btnDown.setAttribute("aria-label", `Przesuń półkę ${shelf.name} w dół`);
      btnDown.disabled = index === shelves.length - 1;
      btnDown.appendChild(createSvgIcon(ICONS.down, 13, 13));
      btnDown.addEventListener("click", (e) => {
        e.stopPropagation();
        moveShelf(activeShop.id, index, 1);
      });

      const btnMerge = document.createElement("button");
      btnMerge.type = "button";
      btnMerge.className = "icon-btn";
      btnMerge.title = "Scal tę półkę z inną półką";
      btnMerge.setAttribute("aria-label", `Scal półkę ${shelf.name} z inną`);
      btnMerge.disabled = shelves.length < 2;
      btnMerge.appendChild(createSvgIcon(ICONS.merge, 13, 13));
      btnMerge.addEventListener("click", (e) => {
        e.stopPropagation();
        openMergeShelfModal(shelf, shelves, assignedCounts);
      });

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "icon-btn";
      btnEdit.title = "Zmień nazwę półki (inline)";
      btnEdit.setAttribute("aria-label", `Edytuj półkę ${shelf.name}`);
      btnEdit.appendChild(createSvgIcon(ICONS.edit, 13, 13));
      btnEdit.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerRenameShelf();
      });

      const btnDelete = document.createElement("button");
      btnDelete.type = "button";
      btnDelete.className = "icon-btn danger";
      btnDelete.title = "Usuń półkę";
      btnDelete.setAttribute("aria-label", `Usuń półkę ${shelf.name}`);
      btnDelete.appendChild(createSvgIcon(ICONS.trash, 13, 13));
      btnDelete.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteShelfModal(shelf, assignedCount);
      });

      actions.append(btnUp, btnDown, btnMerge, btnEdit, btnDelete);
      row.append(handle, main, actions);

      const selectShelf = () => {
        if (row.dataset.editing === "1") return;
        if (shopsUi.activeShelfId === shelf.id) return;
        shopsUi.activeShelfId = shelf.id;
        renderShelvesPane();
        renderShelfArticlesPane();
      };

      row.addEventListener("click", selectShelf);
      row.addEventListener("keydown", (e) => {
        if (e.target !== row) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectShelf();
        }
      });

      // Reorder shelves via drag & drop
      attachRowDragHandlers(row, "shelf", shelf.id, async (fromId, toId, insertAfter) => {
        const ids = shelves.map((sh) => sh.id);
        const reordered = reorderIdArray(ids, fromId, toId, insertAfter);
        if (reordered) {
          await reorderShelves(activeShop.id, reordered);
        }
      });

      // Also accept articles dragged from Column 3 onto this shelf
      row.addEventListener("dragover", (e) => {
        if (!dragContext || dragContext.type !== "shelf-article") return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        row.classList.add("drag-over-target");
      });

      row.addEventListener("dragleave", () => {
        row.classList.remove("drag-over-target");
      });

      row.addEventListener("drop", async (e) => {
        if (!dragContext || dragContext.type !== "shelf-article") return;
        e.preventDefault();
        row.classList.remove("drag-over-target");
        const { id: articleId, name: articleName } = dragContext;
        dragContext = null;
        await setArticleShelf(articleId, activeShop.id, shelf.id, {
          toastMessage: `Przypisano „${articleName}” do półki „${shelf.name}”.`,
        });
      });

      elShelvesList.appendChild(row);
    });
  }

  function renderShelfArticlesPane() {
    const activeShop = getShopById(shopsUi.activeShopId);
    const shopShelves = getShelvesForShop(shopsUi.activeShopId);
    const activeShelf = shopShelves.find((sh) => sh.id === shopsUi.activeShelfId) || null;
    const filterButtons = elShelfArticlesFilterTabs.querySelectorAll(".filter-pill");

    elShelfArticlesList.textContent = "";

    if (!activeShop || !activeShelf) {
      elShelfArticlesCount.textContent = "0";
      elActiveShelfSubtitle.textContent = activeShop
        ? "Dodaj lub wybierz półkę w środkowej kolumnie"
        : "Najpierw wybierz sklep i półkę";
      elInputFilterShelfArticles.disabled = true;
      filterButtons.forEach((b) => {
        b.disabled = true;
      });

      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Brak wybranej półki";
      const desc = document.createElement("div");
      desc.textContent = "Wybierz półkę, aby zaznaczyć leżące na niej artykuły z katalogu.";
      empty.append(title, desc);
      elShelfArticlesList.appendChild(empty);
      return;
    }

    elInputFilterShelfArticles.disabled = false;
    filterButtons.forEach((b) => {
      b.disabled = false;
      b.classList.toggle("active", b.dataset.filter === shopsUi.filterMode);
    });

    const shelfMap = getShelfMapForShop(activeShop.id);
    const shelfNameById = new Map(shopShelves.map((sh) => [sh.id, sh.name]));
    const assignedHereCount = state.articles.filter(
      (a) => shelfMap[String(a.id)] === activeShelf.id
    ).length;

    elShelfArticlesCount.textContent = String(assignedHereCount);
    elActiveShelfSubtitle.textContent = `Półka: ${activeShelf.name} (${activeShop.name}) · przeciągnij na inną półkę lub zaznacz`;

    if (state.articles.length === 0) {
      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Katalog artykułów jest pusty";
      const desc = document.createElement("div");
      desc.textContent = "Dodaj najpierw lokalizacje i artykuły w widoku Lista zakupów.";
      empty.append(title, desc);
      elShelfArticlesList.appendChild(empty);
      return;
    }

    const q = shopsUi.searchQuery.trim().toLowerCase();
    let visibleTotal = 0;

    for (const loc of state.locations) {
      const locArticles = getArticlesForLocation(loc.id).filter((art) => {
        const assignedShelfId = shelfMap[String(art.id)] ?? null;
        if (shopsUi.filterMode === "assigned" && assignedShelfId !== activeShelf.id) {
          return false;
        }
        if (shopsUi.filterMode === "unassigned" && assignedShelfId !== null) {
          return false;
        }
        if (q) {
          const matchArt = art.name.toLowerCase().includes(q);
          const matchLoc = loc.name.toLowerCase().includes(q);
          if (!matchArt && !matchLoc) return false;
        }
        return true;
      });

      if (locArticles.length === 0) continue;
      visibleTotal += locArticles.length;

      const groupEl = document.createElement("div");
      groupEl.className = "assign-location-group";

      const heading = document.createElement("div");
      heading.className = "assign-location-heading";
      heading.textContent = loc.name;
      groupEl.appendChild(heading);

      for (const art of locArticles) {
        const assignedShelfId = shelfMap[String(art.id)] ?? null;
        const isOnThisShelf = assignedShelfId === activeShelf.id;
        const otherShelfName =
          assignedShelfId !== null && !isOnThisShelf
            ? shelfNameById.get(assignedShelfId) || null
            : null;

        const row = document.createElement("div");
        row.className = "row-item article-row" + (isOnThisShelf ? " checked" : "");
        row.draggable = true;

        const handle = document.createElement("span");
        handle.className = "drag-handle";
        handle.title = "Przeciągnij na dowolną półkę w środkowej kolumnie";
        handle.appendChild(createSvgIcon(ICONS.grip, 14, 14));

        const label = document.createElement("label");
        label.className = "article-label";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "article-checkbox";
        checkbox.checked = isOnThisShelf;
        checkbox.addEventListener("change", () => {
          setArticleShelf(art.id, activeShop.id, checkbox.checked ? activeShelf.id : null);
        });

        const nameSpan = document.createElement("span");
        nameSpan.className = "article-name";
        nameSpan.textContent = art.name;

        label.append(checkbox, nameSpan);
        row.append(handle, label);

        if (otherShelfName) {
          const badge = document.createElement("span");
          badge.className = "assign-other-shelf";
          badge.textContent = `↳ ${otherShelfName}`;
          badge.title = `Obecnie na półce: ${otherShelfName} (zaznaczenie lub przeciągnięcie przeniesie artykuł)`;
          row.appendChild(badge);
        }

        row.addEventListener("dragstart", (e) => {
          dragContext = { type: "shelf-article", id: art.id, name: art.name };
          row.classList.add("dragging");
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(art.id));
        });

        row.addEventListener("dragend", () => {
          row.classList.remove("dragging");
          dragContext = null;
          document
            .querySelectorAll(".drag-over-target")
            .forEach((el) => el.classList.remove("drag-over-target"));
        });

        groupEl.appendChild(row);
      }

      elShelfArticlesList.appendChild(groupEl);
    }

    if (visibleTotal === 0) {
      const empty = document.createElement("div");
      empty.className = "col-empty";
      const title = document.createElement("strong");
      title.textContent = "Brak pasujących artykułów";
      const desc = document.createElement("div");
      desc.textContent = "Zmień filtr lub frazę wyszukiwania powyżej.";
      empty.append(title, desc);
      elShelfArticlesList.appendChild(empty);
    }
  }

  function openCloneShopModal(shop, shelfCount) {
    const form = document.createElement("form");

    const nameGroup = document.createElement("div");
    nameGroup.className = "field-group";
    const label = document.createElement("label");
    label.htmlFor = "modal-clone-shop-name";
    label.textContent = "Nazwa nowego sklepu";
    const input = document.createElement("input");
    input.id = "modal-clone-shop-name";
    input.type = "text";
    input.maxLength = 200;
    input.value = `${shop.name} (kopia)`;
    nameGroup.append(label, input);

    const checkLabel = document.createElement("label");
    checkLabel.className = "checkbox-field";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "article-checkbox";
    checkbox.checked = true;
    const checkText = document.createElement("span");
    checkText.textContent = `Skopiuj półki (${shelfCount}) wraz z przypisaniami artykułów`;
    checkLabel.append(checkbox, checkText);

    form.append(nameGroup, checkLabel);

    const submit = async () => {
      const name = input.value.trim();
      if (!name) {
        showToast("Nazwa sklepu nie może być pusta.", true);
        return;
      }
      try {
        const cloned = await api(`/api/shops/${shop.id}/clone`, {
          method: "POST",
          body: { name, copy_assignments: checkbox.checked },
        });
        shopsUi.activeShopId = cloned.id;
        shopsUi.activeShelfId = null;
        closeModal();
        await refreshState();
        showToast(
          `Utworzono sklep „${cloned.name}” (półek: ${cloned.shelves_copied}, przypisań: ${cloned.assignments_copied}).`
        );
      } catch (err) {
        showToast(err.message, true);
      }
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });

    openModal({
      title: `Sklonuj sklep „${shop.name}”`,
      bodyEl: form,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        { label: "Sklonuj", className: "btn btn-primary", onClick: submit },
      ],
    });
  }

  function openMergeShelfModal(sourceShelf, allShelves, assignedCounts) {
    const others = allShelves.filter((sh) => sh.id !== sourceShelf.id);
    if (others.length === 0) return;

    const form = document.createElement("form");
    const srcCount = assignedCounts.get(sourceShelf.id) || 0;

    const info = document.createElement("p");
    info.textContent = `Wszystkie artykuły z półki „${sourceShelf.name}” (${srcCount}) zostaną przeniesione na wybraną półkę docelową, a półka „${sourceShelf.name}” zostanie usunięta.`;

    const group = document.createElement("div");
    group.className = "field-group";
    const label = document.createElement("label");
    label.htmlFor = "modal-merge-target-shelf";
    label.textContent = "Półka docelowa";
    const select = document.createElement("select");
    select.id = "modal-merge-target-shelf";

    for (const sh of others) {
      const opt = document.createElement("option");
      opt.value = String(sh.id);
      const cnt = assignedCounts.get(sh.id) || 0;
      opt.textContent = `${sh.name} (${cnt})`;
      select.appendChild(opt);
    }

    group.append(label, select);
    form.append(info, group);

    const submit = async () => {
      const targetId = Number(select.value);
      const targetShelf = others.find((sh) => sh.id === targetId);
      try {
        const res = await api(`/api/shelves/${sourceShelf.id}/merge`, {
          method: "POST",
          body: { target_shelf_id: targetId },
        });
        shopsUi.activeShelfId = targetId;
        closeModal();
        await refreshState();
        showToast(
          `Scalono „${sourceShelf.name}” z „${targetShelf ? targetShelf.name : ""}” (przeniesiono artykułów: ${res.moved_articles}).`
        );
      } catch (err) {
        showToast(err.message, true);
      }
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });

    openModal({
      title: `Scal półkę „${sourceShelf.name}”`,
      bodyEl: form,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        { label: "Scal półki", className: "btn btn-primary", onClick: submit },
      ],
    });
  }

  function openDeleteShopModal(shop, shelfCount) {
    const p = document.createElement("p");
    p.textContent =
      shelfCount > 0
        ? `Czy na pewno chcesz usunąć sklep „${shop.name}”? Zostaną usunięte jego półki (${shelfCount}) oraz przypisania artykułów do tych półek. Katalog artykułów i listy zakupów pozostaną nietknięte.`
        : `Czy na pewno chcesz usunąć sklep „${shop.name}”?`;

    openModal({
      title: "Usuń sklep",
      bodyEl: p,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        {
          label: "Usuń",
          className: "btn btn-danger",
          onClick: async () => {
            try {
              await api(`/api/shops/${shop.id}`, { method: "DELETE" });
              closeModal();
              await refreshState();
              showToast(`Usunięto sklep „${shop.name}”.`);
            } catch (err) {
              showToast(err.message, true);
            }
          },
        },
      ],
    });
  }

  function openDeleteShelfModal(shelf, assignedCount) {
    const p = document.createElement("p");
    p.textContent =
      assignedCount > 0
        ? `Czy na pewno chcesz usunąć półkę „${shelf.name}”? Przypisane do niej artykuły (${assignedCount}) pozostaną w katalogu domowym jako nieprzypisane do półki.`
        : `Czy na pewno chcesz usunąć pustą półkę „${shelf.name}”?`;

    openModal({
      title: "Usuń półkę",
      bodyEl: p,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        {
          label: "Usuń",
          className: "btn btn-danger",
          onClick: async () => {
            try {
              await api(`/api/shelves/${shelf.id}`, { method: "DELETE" });
              closeModal();
              await refreshState();
              showToast(`Usunięto półkę „${shelf.name}”.`);
            } catch (err) {
              showToast(err.message, true);
            }
          },
        },
      ],
    });
  }

  // --- Modal System ---
  function openModal({ title, bodyEl, footerButtons }) {
    elModalTitle.textContent = title;
    elModalBody.textContent = "";
    elModalBody.appendChild(bodyEl);
    elModalFooter.textContent = "";

    for (const btnCfg of footerButtons) {
      const btn = document.createElement("button");
      btn.type = btnCfg.type || "button";
      btn.className = btnCfg.className || "btn btn-secondary";
      btn.textContent = btnCfg.label;
      btn.addEventListener("click", btnCfg.onClick);
      elModalFooter.appendChild(btn);
    }

    elModalBackdrop.classList.remove("hidden");
    const firstInput = elModalBody.querySelector("input, select, button");
    if (firstInput) {
      firstInput.focus();
      if (firstInput.select) firstInput.select();
    }
  }

  function closeModal() {
    elModalBackdrop.classList.add("hidden");
    elModalBody.textContent = "";
    elModalFooter.textContent = "";
  }

  function openNewListModal() {
    const form = document.createElement("form");
    const group = document.createElement("div");
    group.className = "field-group";

    const label = document.createElement("label");
    label.htmlFor = "modal-list-name";
    label.textContent = "Nazwa nowej listy zakupów";

    const input = document.createElement("input");
    input.id = "modal-list-name";
    input.type = "text";
    input.maxLength = 200;
    input.placeholder = "Np. Zakupy tygodniowe, Weekend, Drogeria…";

    group.append(label, input);
    form.appendChild(group);

    const submit = async () => {
      const name = input.value.trim();
      if (!name) {
        input.focus();
        showToast("Podaj nazwę listy zakupów.", true);
        return;
      }
      try {
        await flushPendingNotes();
        const created = await api("/api/lists", {
          method: "POST",
          body: { name },
        });
        state.activeListId = created.id;
        closeModal();
        await refreshState();
        showToast(`Utworzono listę „${created.name}”.`);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });

    openModal({
      title: "Nowa lista zakupów",
      bodyEl: form,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        { label: "Utwórz", className: "btn btn-primary", onClick: submit },
      ],
    });
  }

  function openManageListsModal() {
    const container = document.createElement("div");

    const renderListRows = () => {
      container.textContent = "";
      if (state.lists.length === 0) {
        const p = document.createElement("p");
        p.textContent = "Brak list zakupów.";
        container.appendChild(p);
        return;
      }

      state.lists.forEach((list, index) => {
        const row = document.createElement("div");
        row.className = "manage-list-row";

        const nameSpan = document.createElement("span");
        nameSpan.className = "manage-list-name";
        nameSpan.textContent = list.name;
        nameSpan.title = list.name;

        const count = (state.selections[String(list.id)] || []).length;
        const countSpan = document.createElement("span");
        countSpan.className = "manage-list-count";
        countSpan.textContent = `${count} zazn.`;

        const btnUp = document.createElement("button");
        btnUp.type = "button";
        btnUp.className = "icon-btn";
        btnUp.title = "Przesuń w górę";
        btnUp.disabled = index === 0;
        btnUp.appendChild(createSvgIcon(ICONS.up, 13, 13));
        btnUp.addEventListener("click", async () => {
          const ids = state.lists.map((l) => l.id);
          [ids[index], ids[index - 1]] = [ids[index - 1], ids[index]];
          await reorderLists(ids);
          renderListRows();
        });

        const btnDown = document.createElement("button");
        btnDown.type = "button";
        btnDown.className = "icon-btn";
        btnDown.title = "Przesuń w dół";
        btnDown.disabled = index === state.lists.length - 1;
        btnDown.appendChild(createSvgIcon(ICONS.down, 13, 13));
        btnDown.addEventListener("click", async () => {
          const ids = state.lists.map((l) => l.id);
          [ids[index], ids[index + 1]] = [ids[index + 1], ids[index]];
          await reorderLists(ids);
          renderListRows();
        });

        const btnEdit = document.createElement("button");
        btnEdit.type = "button";
        btnEdit.className = "icon-btn";
        btnEdit.title = "Zmień nazwę listy";
        btnEdit.appendChild(createSvgIcon(ICONS.edit, 13, 13));
        btnEdit.addEventListener("click", () => openRenameListModal(list));

        const btnDelete = document.createElement("button");
        btnDelete.type = "button";
        btnDelete.className = "icon-btn danger";
        btnDelete.title = "Usuń listę";
        btnDelete.appendChild(createSvgIcon(ICONS.trash, 13, 13));
        btnDelete.addEventListener("click", () => openDeleteListModal(list));

        row.append(nameSpan, countSpan, btnUp, btnDown, btnEdit, btnDelete);
        container.appendChild(row);
      });
    };

    renderListRows();

    openModal({
      title: "Zarządzaj listami zakupów",
      bodyEl: container,
      footerButtons: [
        { label: "Nowa lista", className: "btn btn-primary", onClick: openNewListModal },
        { label: "Zamknij", className: "btn btn-secondary", onClick: closeModal },
      ],
    });
  }

  function openRenameListModal(list) {
    const form = document.createElement("form");
    const group = document.createElement("div");
    group.className = "field-group";

    const label = document.createElement("label");
    label.htmlFor = "modal-rename-list";
    label.textContent = "Nowa nazwa listy zakupów";

    const input = document.createElement("input");
    input.id = "modal-rename-list";
    input.type = "text";
    input.maxLength = 200;
    input.value = list.name;

    group.append(label, input);
    form.appendChild(group);

    const submit = async () => {
      const name = input.value.trim();
      if (!name) {
        showToast("Nazwa listy nie może być pusta.", true);
        return;
      }
      try {
        await api(`/api/lists/${list.id}`, {
          method: "PATCH",
          body: { name },
        });
        closeModal();
        await refreshState();
        showToast("Zmieniono nazwę listy.");
      } catch (err) {
        showToast(err.message, true);
      }
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });

    openModal({
      title: "Zmień nazwę listy",
      bodyEl: form,
      footerButtons: [
        { label: "Wróć", className: "btn btn-secondary", onClick: openManageListsModal },
        { label: "Zapisz", className: "btn btn-primary", onClick: submit },
      ],
    });
  }

  function openDeleteListModal(list) {
    const p = document.createElement("p");
    p.textContent = `Czy na pewno chcesz usunąć listę „${list.name}”? Zostaną usunięte jej zaznaczenia oraz dopiski. Katalog lokalizacji i artykułów w domu pozostanie nietknięty.`;

    openModal({
      title: "Usuń listę zakupów",
      bodyEl: p,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: openManageListsModal },
        {
          label: "Usuń listę",
          className: "btn btn-danger",
          onClick: async () => {
            try {
              if (notesDirtyListId === list.id) {
                notesDirty = false;
                notesDirtyListId = null;
                if (notesSaveTimer !== null) {
                  window.clearTimeout(notesSaveTimer);
                  notesSaveTimer = null;
                }
              }
              await api(`/api/lists/${list.id}`, { method: "DELETE" });
              closeModal();
              await refreshState();
              showToast(`Usunięto listę „${list.name}”.`);
            } catch (err) {
              showToast(err.message, true);
            }
          },
        },
      ],
    });
  }

  function openEditLocationModal(loc) {
    const form = document.createElement("form");
    const group = document.createElement("div");
    group.className = "field-group";

    const label = document.createElement("label");
    label.htmlFor = "modal-edit-location";
    label.textContent = "Nazwa lokalizacji";

    const input = document.createElement("input");
    input.id = "modal-edit-location";
    input.type = "text";
    input.maxLength = 200;
    input.value = loc.name;

    group.append(label, input);
    form.appendChild(group);

    const submit = async () => {
      const name = input.value.trim();
      if (!name) {
        showToast("Nazwa lokalizacji nie może być pusta.", true);
        return;
      }
      try {
        await api(`/api/locations/${loc.id}`, {
          method: "PATCH",
          body: { name },
        });
        closeModal();
        await refreshState();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });

    openModal({
      title: "Edytuj lokalizację",
      bodyEl: form,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        { label: "Zapisz", className: "btn btn-primary", onClick: submit },
      ],
    });
  }

  function openDeleteLocationModal(loc, articleCount) {
    const p = document.createElement("p");
    p.textContent =
      articleCount > 0
        ? `Czy na pewno chcesz usunąć lokalizację „${loc.name}”? Spowoduje to również usunięcie przypisanych do niej artykułów (${articleCount}) ze wszystkich list zakupów.`
        : `Czy na pewno chcesz usunąć pustą lokalizację „${loc.name}”?`;

    openModal({
      title: "Usuń lokalizację",
      bodyEl: p,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        {
          label: "Usuń",
          className: "btn btn-danger",
          onClick: async () => {
            try {
              await api(`/api/locations/${loc.id}`, { method: "DELETE" });
              closeModal();
              await refreshState();
              showToast(`Usunięto lokalizację „${loc.name}”.`);
            } catch (err) {
              showToast(err.message, true);
            }
          },
        },
      ],
    });
  }

  function openEditArticleModal(article) {
    const form = document.createElement("form");

    const nameGroup = document.createElement("div");
    nameGroup.className = "field-group";
    const nameLabel = document.createElement("label");
    nameLabel.htmlFor = "modal-edit-article-name";
    nameLabel.textContent = "Nazwa artykułu";
    const nameInput = document.createElement("input");
    nameInput.id = "modal-edit-article-name";
    nameInput.type = "text";
    nameInput.maxLength = 200;
    nameInput.value = article.name;
    nameGroup.append(nameLabel, nameInput);

    const locGroup = document.createElement("div");
    locGroup.className = "field-group";
    const locLabel = document.createElement("label");
    locLabel.htmlFor = "modal-edit-article-loc";
    locLabel.textContent = "Lokalizacja w domu";
    const locSelect = document.createElement("select");
    locSelect.id = "modal-edit-article-loc";
    for (const loc of state.locations) {
      const opt = document.createElement("option");
      opt.value = String(loc.id);
      opt.textContent = loc.name;
      if (loc.id === article.location_id) opt.selected = true;
      locSelect.appendChild(opt);
    }
    locGroup.append(locLabel, locSelect);

    form.append(nameGroup, locGroup);

    // Editable list of article variants (quantities / weights / types)
    const variantsBox = document.createElement("div");
    variantsBox.className = "edit-article-shelves";
    const variantsTitle = document.createElement("div");
    variantsTitle.className = "edit-article-shelves-title";
    variantsTitle.textContent = "Warianty (ilości / rodzaje)";
    variantsBox.appendChild(variantsTitle);

    const draftVariants = getVariantsForArticle(article.id).map((v) => ({
      id: v.id,
      label: v.label,
    }));

    const variantsListEl = document.createElement("div");
    variantsListEl.className = "edit-variants-list";

    const renderDraftVariants = () => {
      variantsListEl.textContent = "";
      if (draftVariants.length === 0) {
        const empty = document.createElement("p");
        empty.className = "edit-variants-empty";
        empty.textContent = "Brak wariantów — dodaj poniżej np. x1, x2, 500g lub płatki.";
        variantsListEl.appendChild(empty);
        return;
      }

      draftVariants.forEach((v, idx) => {
        const row = document.createElement("div");
        row.className = "edit-variant-row";

        const btnUp = document.createElement("button");
        btnUp.type = "button";
        btnUp.className = "icon-btn";
        btnUp.title = "Przesuń w górę";
        btnUp.disabled = idx === 0;
        btnUp.appendChild(createSvgIcon(ICONS.up, 13, 13));
        btnUp.addEventListener("click", () => {
          [draftVariants[idx], draftVariants[idx - 1]] = [
            draftVariants[idx - 1],
            draftVariants[idx],
          ];
          renderDraftVariants();
        });

        const btnDown = document.createElement("button");
        btnDown.type = "button";
        btnDown.className = "icon-btn";
        btnDown.title = "Przesuń w dół";
        btnDown.disabled = idx === draftVariants.length - 1;
        btnDown.appendChild(createSvgIcon(ICONS.down, 13, 13));
        btnDown.addEventListener("click", () => {
          [draftVariants[idx], draftVariants[idx + 1]] = [
            draftVariants[idx + 1],
            draftVariants[idx],
          ];
          renderDraftVariants();
        });

        const vInput = document.createElement("input");
        vInput.type = "text";
        vInput.maxLength = 200;
        vInput.value = v.label;
        vInput.setAttribute("aria-label", `Wariant ${idx + 1}`);
        vInput.addEventListener("input", () => {
          v.label = vInput.value;
        });

        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "icon-btn danger";
        btnDel.title = "Usuń wariant";
        btnDel.appendChild(createSvgIcon(ICONS.trash, 13, 13));
        btnDel.addEventListener("click", () => {
          draftVariants.splice(idx, 1);
          renderDraftVariants();
        });

        row.append(btnUp, btnDown, vInput, btnDel);
        variantsListEl.appendChild(row);
      });
    };

    const addVarRow = document.createElement("div");
    addVarRow.className = "edit-variant-add";
    const addVarInput = document.createElement("input");
    addVarInput.type = "text";
    addVarInput.maxLength = 200;
    addVarInput.placeholder = "Dodaj wariant, np. x1, x2, 500g, płatki…";
    addVarInput.setAttribute("aria-label", "Nowy wariant artykułu");

    const addVariantFromInput = () => {
      const val = addVarInput.value.trim();
      if (!val) return false;
      if (draftVariants.some((v) => v.label.trim() === val)) {
        showToast(`Wariant „${val}” już istnieje.`, true);
        return false;
      }
      draftVariants.push({ id: null, label: val });
      addVarInput.value = "";
      renderDraftVariants();
      addVarInput.focus();
      return true;
    };

    addVarInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addVariantFromInput();
      }
    });

    const btnAddVar = document.createElement("button");
    btnAddVar.type = "button";
    btnAddVar.className = "btn btn-secondary btn-sm";
    btnAddVar.textContent = "Dodaj";
    btnAddVar.addEventListener("click", () => {
      addVariantFromInput();
    });

    addVarRow.append(addVarInput, btnAddVar);
    renderDraftVariants();
    variantsBox.append(variantsListEl, addVarRow);
    form.appendChild(variantsBox);

    const shopShelfSelects = [];
    if (state.shops.length > 0) {
      const shelvesBox = document.createElement("div");
      shelvesBox.className = "edit-article-shelves";
      const shelvesTitle = document.createElement("div");
      shelvesTitle.className = "edit-article-shelves-title";
      shelvesTitle.textContent = "Półki w sklepach";
      shelvesBox.appendChild(shelvesTitle);

      for (const shop of state.shops) {
        const row = document.createElement("div");
        row.className = "edit-article-shop-row";

        const lbl = document.createElement("label");
        lbl.htmlFor = `modal-edit-article-shop-${shop.id}`;
        lbl.textContent = shop.name;
        lbl.title = shop.name;

        const sel = document.createElement("select");
        sel.id = `modal-edit-article-shop-${shop.id}`;
        const shopShelves = getShelvesForShop(shop.id);
        const currentShelfId = getArticleShelfId(shop.id, article.id);

        if (shopShelves.length === 0) {
          const opt = document.createElement("option");
          opt.value = "";
          opt.textContent = "Brak zdefiniowanych półek";
          sel.appendChild(opt);
          sel.disabled = true;
        } else {
          const noneOpt = document.createElement("option");
          noneOpt.value = "";
          noneOpt.textContent = "Bez przypisanej półki";
          sel.appendChild(noneOpt);
          for (const sh of shopShelves) {
            const opt = document.createElement("option");
            opt.value = String(sh.id);
            opt.textContent = sh.name;
            if (sh.id === currentShelfId) opt.selected = true;
            sel.appendChild(opt);
          }
          shopShelfSelects.push({ shopId: shop.id, initialShelfId: currentShelfId, selectEl: sel });
        }

        row.append(lbl, sel);
        shelvesBox.appendChild(row);
      }

      form.appendChild(shelvesBox);
    }

    const submit = async () => {
      const name = nameInput.value.trim();
      if (!name) {
        showToast("Nazwa artykułu nie może być pusta.", true);
        return;
      }
      // Include any pending text typed into the quick-add variant box
      const pendingVar = addVarInput.value.trim();
      if (pendingVar && !draftVariants.some((v) => v.label.trim() === pendingVar)) {
        draftVariants.push({ id: null, label: pendingVar });
        addVarInput.value = "";
      }

      const cleanedVariants = [];
      const seenLabels = new Set();
      for (const v of draftVariants) {
        const lbl = v.label.trim();
        if (!lbl) {
          showToast("Nazwa wariantu nie może być pusta.", true);
          return;
        }
        if (seenLabels.has(lbl)) {
          showToast(`Zduplikowany wariant: „${lbl}”.`, true);
          return;
        }
        seenLabels.add(lbl);
        cleanedVariants.push(v.id != null ? { id: v.id, label: lbl } : { label: lbl });
      }

      const locationId = Number(locSelect.value);
      try {
        await api(`/api/articles/${article.id}`, {
          method: "PATCH",
          body: { name, location_id: locationId },
        });
        await api(`/api/articles/${article.id}/variants`, {
          method: "PUT",
          body: { variants: cleanedVariants },
        });
        for (const item of shopShelfSelects) {
          const nextShelfId = item.selectEl.value ? Number(item.selectEl.value) : null;
          if (nextShelfId !== item.initialShelfId) {
            await api(`/api/articles/${article.id}/shelf`, {
              method: "POST",
              body: { shop_id: item.shopId, shelf_id: nextShelfId },
            });
          }
        }
        closeModal();
        await refreshState();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });

    openModal({
      title: "Edytuj artykuł",
      bodyEl: form,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        { label: "Zapisz", className: "btn btn-primary", onClick: submit },
      ],
    });
  }

  function openDeleteArticleModal(article) {
    const p = document.createElement("p");
    p.textContent = `Czy na pewno chcesz usunąć artykuł „${article.name}” z katalogu domowego? Zostanie on również usunięty z zaznaczeń na wszystkich listach.`;

    openModal({
      title: "Usuń artykuł",
      bodyEl: p,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        {
          label: "Usuń",
          className: "btn btn-danger",
          onClick: async () => {
            try {
              await api(`/api/articles/${article.id}`, { method: "DELETE" });
              closeModal();
              await refreshState();
            } catch (err) {
              showToast(err.message, true);
            }
          },
        },
      ],
    });
  }

  function openClearSelectionsModal() {
    const activeList = getActiveList();
    if (!activeList) return;
    const p = document.createElement("p");
    p.textContent = `Czy odznaczyć wszystkie zaznaczone artykuły na liście „${activeList.name}”? Dopiski w polu „Poza listą” pozostaną bez zmian.`;

    openModal({
      title: "Wyczyść zaznaczenia",
      bodyEl: p,
      footerButtons: [
        { label: "Anuluj", className: "btn btn-secondary", onClick: closeModal },
        {
          label: "Odznacz wszystkie",
          className: "btn btn-danger",
          onClick: async () => {
            try {
              await api(`/api/lists/${activeList.id}/selections`, {
                method: "DELETE",
              });
              closeModal();
              await refreshState();
              showToast("Wyczyszczono zaznaczenia na bieżącej liście.");
            } catch (err) {
              showToast(err.message, true);
            }
          },
        },
      ],
    });
  }

  // --- Event Listeners ---
  elBtnViewLists.addEventListener("click", () => setActiveView("lists"));
  elBtnViewShops.addEventListener("click", () => setActiveView("shops"));
  elBtnBackToLists.addEventListener("click", () => setActiveView("lists"));

  elBtnNewList.addEventListener("click", openNewListModal);
  elBtnEmptyNewList.addEventListener("click", openNewListModal);
  elBtnManageLists.addEventListener("click", openManageListsModal);
  elBtnOpenShopsInline.addEventListener("click", () => {
    const activeList = getActiveList();
    setActiveView("shops", { shopId: activeList ? activeList.shop_id : null });
  });
  elBtnClearSelections.addEventListener("click", openClearSelectionsModal);

  elSelectListShop.addEventListener("change", () => {
    const val = elSelectListShop.value;
    updateActiveListShop(val ? Number(val) : null);
  });

  elFormAddShop.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = elInputNewShop.value.trim();
    if (!name) return;
    await createShop(name);
  });

  elFormAddShelf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const activeShop = getShopById(shopsUi.activeShopId);
    if (!activeShop) return;
    const name = elInputNewShelf.value.trim();
    if (!name) return;
    await createShelf(activeShop.id, name);
  });

  elInputFilterShelfArticles.addEventListener("input", () => {
    shopsUi.searchQuery = elInputFilterShelfArticles.value;
    renderShelfArticlesPane();
  });

  elShelfArticlesFilterTabs.addEventListener("click", (e) => {
    const btn = e.target.closest(".filter-pill");
    if (!btn || btn.disabled) return;
    shopsUi.filterMode = btn.dataset.filter || "all";
    renderShelfArticlesPane();
  });

  elFormAddLocation.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = elInputNewLocation.value.trim();
    if (!name) return;
    await createLocation(name);
  });

  elFormAddArticle.addEventListener("submit", async (e) => {
    e.preventDefault();
    const activeLoc = getActiveLocation();
    if (!activeLoc) return;
    const name = elInputNewArticle.value.trim();
    if (!name) return;
    await createArticle(activeLoc.id, name);
  });

  elExtraNotes.addEventListener("input", scheduleNotesSave);
  elExtraNotes.addEventListener("blur", () => {
    flushPendingNotes();
  });

  window.addEventListener("beforeunload", () => {
    if (notesDirty && notesDirtyListId != null && navigator.sendBeacon) {
      // Fallback: flush is best-effort; synchronous PATCH isn't possible with sendBeacon,
      // so we keep debounce short (450ms) and flush on blur/visibilitychange.
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushPendingNotes();
    }
  });

  elModalClose.addEventListener("click", closeModal);
  elModalBackdrop.addEventListener("click", (e) => {
    if (e.target === elModalBackdrop) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!elModalBackdrop.classList.contains("hidden")) {
      closeModal();
    }
  });

  // --- Init ---
  refreshState({ preserveSelection: false }).catch((err) => {
    showToast(`Nie udało się wczytać danych: ${err.message}`, true);
  });
})();
