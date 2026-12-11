"use strict";

(() => {
  // --- Application State ---
  const state = {
    lists: [],
    locations: [],
    articles: [],
    selections: {}, // { [listIdStr]: number[] }
    activeListId: null,
    activeLocationId: null,
  };

  let notesSaveTimer = null;
  let notesDirty = false;
  let notesDirtyListId = null;

  // Drag state
  let dragContext = null; // { type: 'location' | 'article' | 'list', id: number }

  // --- DOM References ---
  const elListTabs = document.getElementById("list-tabs");
  const elBtnNewList = document.getElementById("btn-new-list");
  const elBtnEmptyNewList = document.getElementById("btn-empty-new-list");
  const elBtnManageLists = document.getElementById("btn-manage-lists");

  const elWorkspace = document.getElementById("workspace");
  const elWorkspaceEmpty = document.getElementById("workspace-empty");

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
  const elSelectedList = document.getElementById("selected-list");

  const elNotesStatus = document.getElementById("notes-status");
  const elExtraNotes = document.getElementById("extra-notes");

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
    state.selections = data.selections || {};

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

    saveUiPrefs();
    renderAll();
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
      const row = document.createElement("div");
      row.className = "row-item article-row" + (isChecked ? " checked" : "");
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
      row.append(handle, label, actions);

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
    elSelectedList.textContent = "";

    const groups = [];
    let totalChecked = 0;

    for (const loc of state.locations) {
      const checkedArticles = getArticlesForLocation(loc.id).filter((a) =>
        selectedSet.has(a.id)
      );
      if (checkedArticles.length > 0) {
        groups.push({ location: loc, articles: checkedArticles });
        totalChecked += checkedArticles.length;
      }
    }

    elSelectedCount.textContent = String(totalChecked);
    elBtnClearSelections.disabled = totalChecked === 0;
    elSelectedSubtitle.textContent = activeList
      ? `Lista: ${activeList.name} · ze wszystkich lokalizacji`
      : "Podsumowanie ze wszystkich lokalizacji";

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

    for (const group of groups) {
      const section = document.createElement("div");
      section.className = "summary-group";

      const title = document.createElement("h3");
      title.className = "summary-group-title";
      title.textContent = group.location.name;

      const ul = document.createElement("ul");
      ul.className = "summary-items";

      for (const art of group.articles) {
        const li = document.createElement("li");
        li.className = "summary-item";
        const bullet = document.createElement("span");
        bullet.className = "summary-bullet";
        bullet.setAttribute("aria-hidden", "true");
        const text = document.createElement("span");
        text.textContent = art.name;
        li.append(bullet, text);
        ul.appendChild(li);
      }

      section.append(title, ul);
      elSelectedList.appendChild(section);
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
    const nextSet = new Set(prev);
    if (checked) {
      nextSet.add(articleId);
    } else {
      nextSet.delete(articleId);
    }
    state.selections[key] = Array.from(nextSet);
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

    const submit = async () => {
      const name = nameInput.value.trim();
      if (!name) {
        showToast("Nazwa artykułu nie może być pusta.", true);
        return;
      }
      const locationId = Number(locSelect.value);
      try {
        await api(`/api/articles/${article.id}`, {
          method: "PATCH",
          body: { name, location_id: locationId },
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
  elBtnNewList.addEventListener("click", openNewListModal);
  elBtnEmptyNewList.addEventListener("click", openNewListModal);
  elBtnManageLists.addEventListener("click", openManageListsModal);
  elBtnClearSelections.addEventListener("click", openClearSelectionsModal);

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
    if (e.key === "Escape" && !elModalBackdrop.classList.contains("hidden")) {
      closeModal();
    }
  });

  // --- Init ---
  refreshState({ preserveSelection: false }).catch((err) => {
    showToast(`Nie udało się wczytać danych: ${err.message}`, true);
  });
})();
