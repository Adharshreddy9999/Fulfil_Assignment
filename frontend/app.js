const apiBase = "/api";

function setActiveSection(targetId) {
  const panels = document.querySelectorAll(".panel");
  panels.forEach((p) => p.classList.remove("visible"));
  const target = document.getElementById(targetId);
  if (target) {
    target.classList.add("visible");
  }

  const navItems = document.querySelectorAll(".nav-item");
  navItems.forEach((btn) => {
    if (btn.dataset.target === targetId) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });
}

// ...existing code...

async function jsonFetch(url, options) {
  const response = await fetch(url, options || {});
  const contentType = response.headers.get("content-type") || "";
  let data = null;
  if (contentType.includes("application/json")) {
    data = await response.json();
  } else {
    data = await response.text();
  }
  if (!response.ok) {
    const detail = data && data.detail ? data.detail : response.statusText;
    const message = typeof data === "string" ? data : detail;
    throw new Error(message || "Request failed");
  }
  return data;
}

document.addEventListener("DOMContentLoaded", () => {
  const navButtons = document.querySelectorAll(".nav-item");
  navButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.target;
      if (target) {
        setActiveSection(target);
      }
      if (target === "products-section") {
        loadProducts();
      }
      if (target === "webhooks-section") {
        loadWebhooks();
      }
    });
  });

  setupUploadSection();
  setupProductsSection();
  setupWebhooksSection();
  setActiveSection("upload-section");
  loadProducts();
  loadWebhooks();
});

function setupUploadSection() {
  const uploadForm = document.getElementById("uploadForm");
  const fileInput = document.getElementById("csvFile");
  const uploadButton = document.getElementById("uploadButton");
  const retryButton = document.getElementById("uploadRetryButton");
  const progressBlock = document.getElementById("uploadProgressBlock");
  const progressBar = document.getElementById("uploadProgressBar");
  const statusText = document.getElementById("uploadStatusText");
  const countsText = document.getElementById("uploadCounts");
  const messageEl = document.getElementById("uploadMessage");

  let currentTaskId = null;
  let pollTimer = null;

  function resetState() {
    currentTaskId = null;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    progressBlock.style.display = "none";
    progressBar.style.width = "0%";
    statusText.textContent = "";
    countsText.textContent = "";
    messageEl.textContent = "";
    messageEl.classList.remove("error", "success");
    retryButton.style.display = "none";
    uploadButton.disabled = false;
  }

  async function pollStatus(taskId) {
    try {
      const data = await jsonFetch(`${apiBase}/imports/status/${taskId}`);
      const status = data.status;
      const phase = data.phase;
      const total = data.total_rows || 0;
      const processed = data.processed_rows || 0;

      let label = "";
      if (status === "queued") {
        label = "Queued";
      } else if (status === "running") {
        if (phase === "parsing") {
          label = "Parsing CSV";
        } else if (phase === "importing") {
          label = "Importing products";
        } else {
          label = "Running";
        }
      } else if (status === "completed") {
        label = "Import complete";
      } else if (status === "failed") {
        label = "Import failed";
      } else {
        label = status;
      }

      statusText.textContent = label;
      if (total > 0) {
        const percent = Math.min(100, Math.round((processed / total) * 100));
        progressBar.style.width = `${percent}%`;
        countsText.textContent = `${processed} / ${total} rows`;
      } else {
        progressBar.style.width = "20%";
        countsText.textContent = `${processed} rows processed`;
      }

      if (status === "completed") {
        messageEl.textContent = "Import completed successfully.";
        messageEl.classList.add("success");
        uploadButton.disabled = false;
        retryButton.style.display = "none";
        return;
      }

      if (status === "failed") {
        const errorText = data.error || "Unknown error";
        messageEl.textContent = `Import failed: ${errorText}`;
        messageEl.classList.add("error");
        uploadButton.disabled = false;
        retryButton.style.display = "inline-block";
        return;
      }

      pollTimer = setTimeout(() => pollStatus(taskId), 1500);
    } catch (err) {
      messageEl.textContent = `Error while checking status: ${err.message}`;
      messageEl.classList.add("error");
      uploadButton.disabled = false;
      retryButton.style.display = "inline-block";
    }
  }

  uploadForm.addEventListener("submit", function (e) {
    e.preventDefault();
    messageEl.textContent = "";
    messageEl.classList.remove("error", "success");

    if (!fileInput.files || fileInput.files.length === 0) {
      messageEl.textContent = "Please select a CSV file.";
      messageEl.classList.add("error");
      return;
    }

    const file = fileInput.files[0];
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv")) {
      messageEl.textContent = "Only CSV files are supported.";
      messageEl.classList.add("error");
      return;
    }

    uploadButton.disabled = true;
    retryButton.style.display = "none";
    progressBlock.style.display = "block";
    statusText.textContent = "Uploading";
    progressBar.style.width = "0%";
    countsText.textContent = "";

    const formData = new FormData();
    formData.append("file", file);

    // Use XMLHttpRequest for upload progress
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBase}/imports/upload`, true);

    xhr.upload.onprogress = function (event) {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        progressBar.style.width = percent + "%";
        statusText.textContent = `Uploading (${percent}%)`;
      }
    };

    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          currentTaskId = data.task_id;
          statusText.textContent = "Queued";
          progressBar.style.width = "15%";
          pollStatus(currentTaskId);
        } catch (err) {
          messageEl.textContent = `Upload failed: Invalid response`;
          messageEl.classList.add("error");
          uploadButton.disabled = false;
          retryButton.style.display = "inline-block";
        }
      } else {
        messageEl.textContent = `Upload failed: ${xhr.statusText}`;
        messageEl.classList.add("error");
        uploadButton.disabled = false;
        retryButton.style.display = "inline-block";
      }
    };

    xhr.onerror = function () {
      messageEl.textContent = `Upload failed: Network error`;
      messageEl.classList.add("error");
      uploadButton.disabled = false;
      retryButton.style.display = "inline-block";
    };

    xhr.send(formData);
  });

  retryButton.addEventListener("click", () => {
    resetState();
    fileInput.value = "";
  });
}

let productsState = {
  page: 1,
  pageSize: 20,
  total: 0,
};

function setupProductsSection() {
  const filterForm = document.getElementById("productFilterForm");
  const filterSku = document.getElementById("filterSku");
  const filterName = document.getElementById("filterName");
  const filterDescription = document.getElementById("filterDescription");
  const filterActive = document.getElementById("filterActive");
  const filterClear = document.getElementById("productFilterClear");

  const prevPageBtn = document.getElementById("productPrevPage");
  const nextPageBtn = document.getElementById("productNextPage");

  const createForm = document.getElementById("productCreateForm");
  const createSku = document.getElementById("createSku");
  const createName = document.getElementById("createName");
  const createDescription = document.getElementById("createDescription");
  // ...existing code...
  const createActive = document.getElementById("createActive");

  const editForm = document.getElementById("productEditForm");
  const editId = document.getElementById("editProductId");
  const editSku = document.getElementById("editSku");
  const editName = document.getElementById("editName");
  const editDescription = document.getElementById("editDescription");
  // ...existing code...
  const editActive = document.getElementById("editActive");
  const editCancel = document.getElementById("editCancel");

  const bulkDeleteButton = document.getElementById("bulkDeleteButton");
  const messageEl = document.getElementById("productMessage");

  filterForm.addEventListener("submit", (e) => {
    e.preventDefault();
    productsState.page = 1;
    loadProducts();
  });

  filterClear.addEventListener("click", () => {
    filterSku.value = "";
    filterName.value = "";
    filterDescription.value = "";
    filterActive.value = "";
    productsState.page = 1;
    loadProducts();
  });

  prevPageBtn.addEventListener("click", () => {
    if (productsState.page > 1) {
      productsState.page -= 1;
      loadProducts();
    }
  });

  nextPageBtn.addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(productsState.total / productsState.pageSize));
    if (productsState.page < totalPages) {
      productsState.page += 1;
      loadProducts();
    }
  });

  createForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    messageEl.textContent = "";
    messageEl.classList.remove("error", "success");

    const payload = {
      sku: createSku.value.trim(),
      name: createName.value.trim(),
      description: createDescription.value.trim() || null,
      // ...existing code...
      active: createActive.checked,
    };

    if (!payload.sku || !payload.name) {
      messageEl.textContent = "SKU and Name are required.";
      messageEl.classList.add("error");
      return;
    }

    try {
      await jsonFetch(`${apiBase}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      messageEl.textContent = "Product created.";
      messageEl.classList.add("success");
      createSku.value = "";
      createName.value = "";
      createDescription.value = "";
      // ...existing code...
      createActive.checked = true;
      loadProducts();
    } catch (err) {
      messageEl.textContent = `Failed to create product: ${err.message}`;
      messageEl.classList.add("error");
    }
  });

  editForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    messageEl.textContent = "";
    messageEl.classList.remove("error", "success");

    const id = editId.value;
    if (!id) {
      messageEl.textContent = "Select a product to edit.";
      messageEl.classList.add("error");
      return;
    }

    const payload = {
      name: editName.value.trim() || null,
      description: editDescription.value.trim() || null,
      // ...existing code...
      active: editActive.checked,
    };

    try {
      await jsonFetch(`${apiBase}/products/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      messageEl.textContent = "Product updated.";
      messageEl.classList.add("success");
      loadProducts();
    } catch (err) {
      messageEl.textContent = `Failed to update product: ${err.message}`;
      messageEl.classList.add("error");
    }
  });

  editCancel.addEventListener("click", () => {
    editId.value = "";
    editSku.value = "";
    editName.value = "";
    editDescription.value = "";
    // ...existing code...
    editActive.checked = false;
  });

  bulkDeleteButton.addEventListener("click", async () => {
    messageEl.textContent = "";
    messageEl.classList.remove("error", "success");

    const confirmed = window.confirm("Are you sure? This cannot be undone.");
    if (!confirmed) {
      return;
    }

    bulkDeleteButton.disabled = true;

    try {
      const data = await jsonFetch(`${apiBase}/products`, {
        method: "DELETE",
      });
      const count = data.deleted || 0;
      messageEl.textContent = `Deleted ${count} products.`;
      messageEl.classList.add("success");
      productsState.page = 1;
      loadProducts();
    } catch (err) {
      messageEl.textContent = `Failed to delete products: ${err.message}`;
      messageEl.classList.add("error");
    } finally {
      bulkDeleteButton.disabled = false;
    }
  });
}

async function loadProducts() {
  const tbody = document.querySelector("#productTable tbody");
  const pageInfo = document.getElementById("productPageInfo");
  const summary = document.getElementById("productSummary");
  const messageEl = document.getElementById("productMessage");

  const filterSku = document.getElementById("filterSku");
  const filterName = document.getElementById("filterName");
  const filterDescription = document.getElementById("filterDescription");
  const filterActive = document.getElementById("filterActive");

  const params = new URLSearchParams();
  params.set("page", String(productsState.page));
  params.set("page_size", String(productsState.pageSize));

  if (filterSku.value.trim()) {
    params.set("sku", filterSku.value.trim());
  }
  if (filterName.value.trim()) {
    params.set("name", filterName.value.trim());
  }
  if (filterDescription.value.trim()) {
    params.set("description", filterDescription.value.trim());
  }
  if (filterActive.value !== "") {
    params.set("active", filterActive.value === "true" ? "true" : "false");
  }

  tbody.innerHTML = "";
  summary.textContent = "Loading products...";
  pageInfo.textContent = "";

  try {
    const data = await jsonFetch(`${apiBase}/products?${params.toString()}`);
    const items = data.items || [];
    productsState.total = data.total || 0;

    if (items.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 8;
      cell.textContent = "No products found.";
      row.appendChild(cell);
      tbody.appendChild(row);
    } else {
      items.forEach((item) => {
        const row = document.createElement("tr");

        const idCell = document.createElement("td");
        idCell.textContent = String(item.id);
        row.appendChild(idCell);

        const skuCell = document.createElement("td");
        skuCell.textContent = item.sku;
        row.appendChild(skuCell);

        const nameCell = document.createElement("td");
        nameCell.textContent = item.name;
        row.appendChild(nameCell);

        // ...existing code...

        const activeCell = document.createElement("td");
        activeCell.textContent = item.active ? "Yes" : "No";
        row.appendChild(activeCell);

        const descCell = document.createElement("td");
        descCell.textContent = item.description || "";
        row.appendChild(descCell);

        const actionsCell = document.createElement("td");
        const editBtn = document.createElement("button");
        editBtn.textContent = "Edit";
        editBtn.className = "secondary small";
        editBtn.addEventListener("click", () => selectProductForEdit(item));

        const deleteBtn = document.createElement("button");
        deleteBtn.textContent = "Delete";
        deleteBtn.className = "danger small";
        deleteBtn.addEventListener("click", async () => {
          const confirmed = window.confirm("Delete this product?");
          if (!confirmed) {
            return;
          }
          try {
            await jsonFetch(`${apiBase}/products/${item.id}`, {
              method: "DELETE",
            });
            loadProducts();
          } catch (err) {
            messageEl.textContent = `Failed to delete product: ${err.message}`;
            messageEl.classList.add("error");
          }
        });

        actionsCell.appendChild(editBtn);
        actionsCell.appendChild(deleteBtn);
        row.appendChild(actionsCell);

        tbody.appendChild(row);
      });
    }

    const totalPages = Math.max(1, Math.ceil(productsState.total / productsState.pageSize));
    pageInfo.textContent = `Page ${productsState.page} of ${totalPages}`;
    summary.textContent = `${productsState.total} products`;
  } catch (err) {
    summary.textContent = "";
    messageEl.textContent = `Failed to load products: ${err.message}`;
    messageEl.classList.add("error");
  }
}

function selectProductForEdit(item) {
  const editId = document.getElementById("editProductId");
  const editSku = document.getElementById("editSku");
  const editName = document.getElementById("editName");
  const editDescription = document.getElementById("editDescription");
  // ...existing code...
  const editActive = document.getElementById("editActive");

  editId.value = String(item.id);
  editSku.value = item.sku;
  editName.value = item.name || "";
  editDescription.value = item.description || "";
  // ...existing code...
  editActive.checked = !!item.active;
}

function setupWebhooksSection() {
  const form = document.getElementById("webhookForm");
  const resetBtn = document.getElementById("webhookReset");

  const idInput = document.getElementById("webhookId");
  const urlInput = document.getElementById("webhookUrl");
  const eventTypeInput = document.getElementById("webhookEventType");
  const descriptionInput = document.getElementById("webhookDescription");
  const activeInput = document.getElementById("webhookActive");

  const messageEl = document.getElementById("webhookMessage");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    messageEl.textContent = "";
    messageEl.classList.remove("error", "success");

    const payload = {
      url: urlInput.value.trim(),
      event_type: eventTypeInput.value.trim(),
      description: descriptionInput.value.trim() || null,
      active: activeInput.checked,
    };

    if (!payload.url || !payload.event_type) {
      messageEl.textContent = "URL and Event Type are required.";
      messageEl.classList.add("error");
      return;
    }

    const id = idInput.value;
    const method = id ? "PUT" : "POST";
    const url = id ? `${apiBase}/webhooks/${id}` : `${apiBase}/webhooks`;

    try {
      await jsonFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (id) {
        messageEl.textContent = "Webhook updated.";
      } else {
        messageEl.textContent = "Webhook created.";
      }
      messageEl.classList.add("success");
      clearWebhookForm();
      loadWebhooks();
    } catch (err) {
      messageEl.textContent = `Failed to save webhook: ${err.message}`;
      messageEl.classList.add("error");
    }
  });

  resetBtn.addEventListener("click", () => {
    clearWebhookForm();
  });
}

function clearWebhookForm() {
  const idInput = document.getElementById("webhookId");
  const urlInput = document.getElementById("webhookUrl");
  const eventTypeInput = document.getElementById("webhookEventType");
  const descriptionInput = document.getElementById("webhookDescription");
  const activeInput = document.getElementById("webhookActive");

  idInput.value = "";
  urlInput.value = "";
  eventTypeInput.value = "";
  descriptionInput.value = "";
  activeInput.checked = true;
}

async function loadWebhooks() {
  const tbody = document.querySelector("#webhookTable tbody");
  const globalMessageEl = document.getElementById("webhookMessage");

  tbody.innerHTML = "";

  try {
    const data = await jsonFetch(`${apiBase}/webhooks`);
    const items = data.items || [];

    if (items.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 6;
      cell.textContent = "No webhooks configured.";
      row.appendChild(cell);
      tbody.appendChild(row);
      return;
    }

    items.forEach((item) => {
      const row = document.createElement("tr");

      const idCell = document.createElement("td");
      idCell.textContent = String(item.id);
      row.appendChild(idCell);

      const urlCell = document.createElement("td");
      urlCell.textContent = item.url;
      row.appendChild(urlCell);

      const eventCell = document.createElement("td");
      eventCell.textContent = item.event_type;
      row.appendChild(eventCell);

      const activeCell = document.createElement("td");
      activeCell.textContent = item.active ? "Yes" : "No";
      row.appendChild(activeCell);

      const descCell = document.createElement("td");
      descCell.textContent = item.description || "";
      row.appendChild(descCell);

      const actionsCell = document.createElement("td");
      const editBtn = document.createElement("button");
      editBtn.textContent = "Edit";
      editBtn.className = "secondary small";
      editBtn.addEventListener("click", () => selectWebhookForEdit(item));

      const testBtn = document.createElement("button");
      testBtn.textContent = "Test";
      testBtn.className = "primary small";

      // Add a span for the test result message next to the Test button
      const testMsg = document.createElement("span");
      testMsg.className = "webhook-test-message";
      testMsg.style.marginLeft = "8px";

      testBtn.addEventListener("click", async () => {
        testMsg.textContent = "Testing...";
        testMsg.className = "webhook-test-message";
        try {
          const result = await jsonFetch(`${apiBase}/webhooks/${item.id}/test`, {
            method: "POST",
          });
          testMsg.textContent = `Test result: ${result.status_code} in ${Math.round(result.response_time_ms)} ms.`;
          testMsg.classList.remove("error");
          testMsg.classList.add("success");
        } catch (err) {
          testMsg.textContent = `Webhook test failed: ${err.message}`;
          testMsg.classList.remove("success");
          testMsg.classList.add("error");
        }
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.textContent = "Delete";
      deleteBtn.className = "danger small";
      deleteBtn.addEventListener("click", async () => {
        const confirmed = window.confirm("Delete this webhook?");
        if (!confirmed) {
          return;
        }
        try {
          await jsonFetch(`${apiBase}/webhooks/${item.id}`, {
            method: "DELETE",
          });
          loadWebhooks();
        } catch (err) {
          testMsg.textContent = `Failed to delete webhook: ${err.message}`;
          testMsg.classList.remove("success");
          testMsg.classList.add("error");
        }
      });

      actionsCell.appendChild(editBtn);
      actionsCell.appendChild(testBtn);
      actionsCell.appendChild(testMsg);
      actionsCell.appendChild(deleteBtn);
      row.appendChild(actionsCell);

      tbody.appendChild(row);
    });
  } catch (err) {
    globalMessageEl.textContent = `Failed to load webhooks: ${err.message}`;
    globalMessageEl.classList.add("error");
  }
}

function selectWebhookForEdit(item) {
  const idInput = document.getElementById("webhookId");
  const urlInput = document.getElementById("webhookUrl");
  const eventTypeInput = document.getElementById("webhookEventType");
  const descriptionInput = document.getElementById("webhookDescription");
  const activeInput = document.getElementById("webhookActive");

  idInput.value = String(item.id);
  urlInput.value = item.url;
  eventTypeInput.value = item.event_type;
  descriptionInput.value = item.description || "";
  activeInput.checked = !!item.active;
}
