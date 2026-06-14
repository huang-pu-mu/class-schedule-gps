const API_BASE_URL = "https://class-schedule-gps-api.vercel.app";

let allGroupsCache = [];

document.addEventListener("DOMContentLoaded", async () => {
  setupTabs();

  await loadGroupsToAllSelects();

  document
    .getElementById("loadOverviewBtn")
    .addEventListener("click", loadOverview);
  document
    .getElementById("clearCacheBtn")
    .addEventListener("click", clearMembersCache);
  document
    .getElementById("createGroupBtn")
    .addEventListener("click", createGroup);
  document
    .getElementById("searchEmpBtn")
    .addEventListener("click", searchEmployee);
  document.getElementById("addMemberBtn").addEventListener("click", addMember);

  document
    .getElementById("loadEditGroupBtn")
    .addEventListener("click", loadEditGroupInfo);
  document
    .getElementById("updateGroupBtn")
    .addEventListener("click", updateGroup);

  document
    .getElementById("loadEditMembersBtn")
    .addEventListener("click", loadEditMembers);

  document
    .getElementById("disableGroupBtn")
    .addEventListener("click", disableGroup);
  document
    .getElementById("loadDisableMembersBtn")
    .addEventListener("click", loadDisableMembers);
});

function setupTabs() {
  const tabButtons = document.querySelectorAll(".tab-btn");
  const pages = document.querySelectorAll(".page");

  tabButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const targetPageId = button.dataset.page;

      tabButtons.forEach((btn) => btn.classList.remove("active"));
      pages.forEach((page) => page.classList.remove("active"));

      button.classList.add("active");
      document.getElementById(targetPageId).classList.add("active");
    });
  });
}

function setButtonLoading(button, isLoading, loadingText = "載入中...") {
  if (!button) return;

  if (isLoading) {
    button.dataset.originalText = button.textContent;
    button.textContent = loadingText;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

function safeArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value.data)) return value.data;
  return [];
}

async function loadGroupsToAllSelects() {
  const response = await fetch(`${API_BASE_URL}/groups`);
  const result = await response.json();

  const enabledGroups = result.data || [];

  const selects = [
    document.getElementById("memberGroupSelect"),
    document.getElementById("editGroupInfoSelect"),
    document.getElementById("editGroupSelect"),
    document.getElementById("disableGroupSelect"),
    document.getElementById("disableMemberGroupSelect"),
  ];

  selects.forEach((select) => {
    select.innerHTML = '<option value="">請選擇群組</option>';

    enabledGroups.forEach((group) => {
      select.innerHTML += `
        <option value="${group.group_id}">
          ${group.group_id}｜${group.group_name}
        </option>
      `;
    });
  });

  allGroupsCache = enabledGroups;
}

async function loadAllGroupsCache() {
  const response = await fetch(`${API_BASE_URL}/admin/all-groups`);
  const result = await response.json();
  allGroupsCache = result.data || [];
  return allGroupsCache;
}

async function loadOverview() {
  const button = document.getElementById("loadOverviewBtn");
  const box = document.getElementById("overviewBox");

  setButtonLoading(button, true, "總覽載入中...");
  box.innerHTML = `<div class="message info">正在讀取群組與成員...</div>`;

  try {
    const groupsResponse = await fetch(`${API_BASE_URL}/admin/all-groups`);
    const membersResponse = await fetch(`${API_BASE_URL}/admin/all-members`);

    const groupsResult = await groupsResponse.json();
    const membersResult = await membersResponse.json();

    const groups = safeArray(groupsResult.data);
    const members = safeArray(membersResult.data);

    groups.sort(
      (a, b) => Number(a.sort_order || 99) - Number(b.sort_order || 99),
    );

    box.innerHTML = "";

    if (groups.length === 0) {
      box.innerHTML = `<div class="message error">目前沒有任何群組</div>`;
      return;
    }

    groups.forEach((group) => {
      const groupMembers = members
        .filter((member) => member.group_id === group.group_id)
        .sort(
          (a, b) => Number(a.sort_order || 99) - Number(b.sort_order || 99),
        );

      const groupStatusClass = group.enabled
        ? "status-enabled"
        : "status-disabled";
      const groupCardClass = group.enabled ? "" : "disabled";
      const groupStatusText = group.enabled ? "啟用" : "停用";
      const groupActionButton = group.enabled
        ? ``
        : `<button class="small-btn success-btn" onclick="enableGroup('${group.group_id}')">啟用群組</button>`;

      let membersHtml = "";

      if (groupMembers.length === 0) {
        membersHtml = `<div class="member-info">此群組目前沒有成員</div>`;
      } else {
        groupMembers.forEach((member) => {
          const memberStatusClass = member.enabled
            ? "status-enabled"
            : "status-disabled";
          const memberCardClass = member.enabled ? "" : "disabled";
          const memberStatusText = member.enabled ? "啟用" : "停用";
          const memberActionButton = member.enabled
            ? ``
            : `<button class="small-btn success-btn" onclick="enableMember('${member.group_id}', '${member.emp_no}')">啟用成員</button>`;

          membersHtml += `
            <div class="member-card ${memberCardClass}">
              <div class="group-header">
                <div>
                  <div class="member-name">${member.name}</div>
                  <div class="member-info">職稱：${member.title}</div>
                  <div class="member-info">員工編號：${member.emp_no}</div>
                  <div class="member-info">EMP_ID：${member.emp_id}</div>
                  <div class="member-info">排序：${member.sort_order}</div>
                </div>
                <span class="status-tag ${memberStatusClass}">${memberStatusText}</span>
              </div>
              <div class="member-actions">
                ${memberActionButton}
              </div>
            </div>
          `;
        });
      }

      box.innerHTML += `
        <div class="group-card ${groupCardClass}">
          <div class="group-header">
            <div>
              <div class="group-title">${group.group_id}｜${group.group_name}</div>
              <div class="group-meta">排序：${group.sort_order}</div>
            </div>
            <span class="status-tag ${groupStatusClass}">${groupStatusText}</span>
          </div>

          <div class="member-actions">
            ${groupActionButton}
          </div>

          ${membersHtml}
        </div>
      `;
    });
  } catch (error) {
    box.innerHTML = `<div class="message error">總覽載入失敗：${error.message}</div>`;
  } finally {
    setButtonLoading(button, false);
  }
}

async function createGroup() {
  const button = document.getElementById("createGroupBtn");
  const groupId = document.getElementById("groupIdInput").value.trim();
  const groupName = document.getElementById("groupNameInput").value.trim();
  const sortOrder = document.getElementById("groupSortInput").value;
  const message = document.getElementById("groupMessage");

  if (!groupId || !groupName) {
    message.textContent = "請輸入群組代號與群組名稱";
    message.className = "message error";
    return;
  }

  setButtonLoading(button, true, "新增中...");

  try {
    const response = await fetch(`${API_BASE_URL}/admin/groups`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        group_id: groupId,
        group_name: groupName,
        sort_order: Number(sortOrder),
      }),
    });

    const result = await response.json();

    if (result.success) {
      message.textContent = result.message || "群組新增成功";
      message.className = "message success";

      document.getElementById("groupIdInput").value = "";
      document.getElementById("groupNameInput").value = "";
      document.getElementById("groupSortInput").value = "99";

      await loadGroupsToAllSelects();
    } else {
      message.textContent = result.message || "群組新增失敗";
      message.className = "message error";
    }
  } catch (error) {
    message.textContent = `群組新增失敗：${error.message}`;
    message.className = "message error";
  } finally {
    setButtonLoading(button, false);
  }
}

async function searchEmployee() {
  const button = document.getElementById("searchEmpBtn");
  const empNo = document.getElementById("empNoInput").value.trim();
  const resultBox = document.getElementById("empSearchResult");

  if (!empNo) {
    resultBox.textContent = "請輸入員工編號";
    resultBox.className = "result-box error";
    return;
  }

  setButtonLoading(button, true, "搜尋中...");

  try {
    const response = await fetch(`${API_BASE_URL}/employee-detail/${empNo}`);
    const result = await response.json();

    if (!result.success) {
      resultBox.textContent = result.message || "查無員工";
      resultBox.className = "result-box error";
      return;
    }

    document.getElementById("empIdInput").value = result.data.EMP_ID;

    resultBox.innerHTML = `
      <div>EMP_ID：${result.data.EMP_ID}</div>
      <div>EMP_NO：${result.data.EMP_NO}</div>
      <div>公司：${result.data.CO_NAME || "-"}</div>
    `;
    resultBox.className = "result-box success";
  } catch (error) {
    resultBox.textContent = `搜尋失敗：${error.message}`;
    resultBox.className = "result-box error";
  } finally {
    setButtonLoading(button, false);
  }
}

async function addMember() {
  const button = document.getElementById("addMemberBtn");
  const groupId = document.getElementById("memberGroupSelect").value;
  const empNo = document.getElementById("empNoInput").value.trim();
  const empId = document.getElementById("empIdInput").value.trim();
  const name = document.getElementById("nameInput").value.trim();
  const title = document.getElementById("titleInput").value.trim();
  const sortOrder = document.getElementById("memberSortInput").value;
  const message = document.getElementById("memberMessage");

  if (!groupId || !empNo || !empId || !name || !title) {
    message.textContent = "請確認群組、員工編號、EMP_ID、姓名、職稱都有填";
    message.className = "message error";
    return;
  }

  setButtonLoading(button, true, "加入中...");

  try {
    const response = await fetch(`${API_BASE_URL}/admin/members`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        group_id: groupId,
        emp_no: empNo,
        emp_id: empId,
        name,
        title,
        sort_order: Number(sortOrder),
      }),
    });

    const result = await response.json();

    if (result.success) {
      message.textContent = result.message || "成員新增成功";
      message.className = "message success";

      document.getElementById("empNoInput").value = "";
      document.getElementById("empIdInput").value = "";
      document.getElementById("nameInput").value = "";
      document.getElementById("titleInput").value = "";
      document.getElementById("memberSortInput").value = "99";
      document.getElementById("empSearchResult").className =
        "result-box hidden";
      document.getElementById("empSearchResult").innerHTML = "";
    } else {
      message.textContent = result.message || "成員新增失敗";
      message.className = "message error";
    }
  } catch (error) {
    message.textContent = `成員新增失敗：${error.message}`;
    message.className = "message error";
  } finally {
    setButtonLoading(button, false);
  }
}

async function loadEditGroupInfo() {
  const button = document.getElementById("loadEditGroupBtn");
  const groupId = document.getElementById("editGroupInfoSelect").value;
  const box = document.getElementById("editGroupBox");
  const message = document.getElementById("editGroupMessage");

  if (!groupId) {
    message.textContent = "請先選擇群組";
    message.className = "message error";
    return;
  }

  setButtonLoading(button, true, "載入中...");

  try {
    const groups = await loadAllGroupsCache();
    const group = groups.find((item) => item.group_id === groupId);

    if (!group) {
      message.textContent = "找不到群組";
      message.className = "message error";
      return;
    }

    document.getElementById("editGroupIdInput").value = group.group_id;
    document.getElementById("editGroupNameInput").value = group.group_name;
    document.getElementById("editGroupSortInput").value = group.sort_order;

    box.classList.remove("hidden");
    message.textContent = "群組資料已載入";
    message.className = "message success";
  } catch (error) {
    message.textContent = `群組資料載入失敗：${error.message}`;
    message.className = "message error";
  } finally {
    setButtonLoading(button, false);
  }
}

async function updateGroup() {
  const button = document.getElementById("updateGroupBtn");
  const groupId = document.getElementById("editGroupIdInput").value.trim();
  const groupName = document.getElementById("editGroupNameInput").value.trim();
  const sortOrder = document.getElementById("editGroupSortInput").value;
  const message = document.getElementById("editGroupMessage");

  if (!groupId || !groupName) {
    message.textContent = "群組名稱不可空白";
    message.className = "message error";
    return;
  }

  if (!confirm(`確定要修改群組 ${groupId} 嗎？`)) return;

  setButtonLoading(button, true, "儲存中...");

  try {
    const response = await fetch(`${API_BASE_URL}/admin/groups`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        group_id: groupId,
        group_name: groupName,
        sort_order: Number(sortOrder),
      }),
    });

    const result = await response.json();

    if (result.success) {
      message.textContent = result.message || "群組修改成功";
      message.className = "message success";

      await loadGroupsToAllSelects();
    } else {
      message.textContent = result.message || "群組修改失敗";
      message.className = "message error";
    }
  } catch (error) {
    message.textContent = `群組修改失敗：${error.message}`;
    message.className = "message error";
  } finally {
    setButtonLoading(button, false);
  }
}

async function loadEditMembers() {
  const button = document.getElementById("loadEditMembersBtn");
  const groupId = document.getElementById("editGroupSelect").value;
  const box = document.getElementById("editMembersBox");

  if (!groupId) {
    box.innerHTML = `<div class="message error">請先選擇群組</div>`;
    return;
  }

  setButtonLoading(button, true, "成員載入中...");
  box.innerHTML = `<div class="message info">正在載入成員...</div>`;

  try {
    const response = await fetch(`${API_BASE_URL}/group-members/${groupId}`);
    const result = await response.json();

    if (!result.success || result.data.length === 0) {
      box.innerHTML = `<div class="message error">此群組沒有啟用中的成員</div>`;
      return;
    }

    box.innerHTML = "";

    result.data.forEach((member) => {
      box.innerHTML += `
        <div class="member-card">
          <div class="member-name">${member.name}</div>

          <label>姓名</label>
          <input type="text" id="editName_${member.emp_no}" value="${member.name}">

          <label>職稱</label>
          <input type="text" id="editTitle_${member.emp_no}" value="${member.title}">

          <label>排序</label>
          <input type="number" id="editSort_${member.emp_no}" value="${member.sort_order}">

          <div class="member-info">員工編號：${member.emp_no}</div>
          <div class="member-info">EMP_ID：${member.emp_id}</div>

          <button class="small-btn secondary" onclick="updateMember('${groupId}', '${member.emp_no}')">
            儲存修改
          </button>
        </div>
      `;
    });
  } catch (error) {
    box.innerHTML = `<div class="message error">載入成員失敗：${error.message}</div>`;
  } finally {
    setButtonLoading(button, false);
  }
}

async function updateMember(groupId, empNo) {
  const name = document.getElementById(`editName_${empNo}`).value.trim();
  const title = document.getElementById(`editTitle_${empNo}`).value.trim();
  const sortOrder = document.getElementById(`editSort_${empNo}`).value;

  if (!name || !title) {
    alert("姓名與職稱不可空白");
    return;
  }

  if (!confirm(`確定要修改員工 ${empNo} 的資料嗎？`)) return;

  const response = await fetch(`${API_BASE_URL}/admin/members`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      group_id: groupId,
      emp_no: empNo,
      name,
      title,
      sort_order: Number(sortOrder),
    }),
  });

  const result = await response.json();

  if (result.success) {
    alert("成員修改成功");
    await loadEditMembers();
  } else {
    alert(result.message || "成員修改失敗");
  }
}

async function disableGroup() {
  const button = document.getElementById("disableGroupBtn");
  const groupId = document.getElementById("disableGroupSelect").value;
  const message = document.getElementById("disableGroupMessage");

  if (!groupId) {
    message.textContent = "請先選擇要停用的群組";
    message.className = "message error";
    return;
  }

  if (!confirm(`確定要停用群組 ${groupId} 嗎？`)) return;

  setButtonLoading(button, true, "停用中...");

  try {
    const result = await patchJson("/admin/groups/disable", {
      group_id: groupId,
    });

    if (result.success) {
      message.textContent = result.message || "群組已停用";
      message.className = "message success";

      await loadGroupsToAllSelects();
    } else {
      message.textContent = result.message || "停用群組失敗";
      message.className = "message error";
    }
  } catch (error) {
    message.textContent = `停用群組失敗：${error.message}`;
    message.className = "message error";
  } finally {
    setButtonLoading(button, false);
  }
}

async function loadDisableMembers() {
  const button = document.getElementById("loadDisableMembersBtn");
  const groupId = document.getElementById("disableMemberGroupSelect").value;
  const box = document.getElementById("disableMembersBox");

  if (!groupId) {
    box.innerHTML = `<div class="message error">請先選擇群組</div>`;
    return;
  }

  setButtonLoading(button, true, "成員載入中...");
  box.innerHTML = `<div class="message info">正在載入成員...</div>`;

  try {
    const response = await fetch(`${API_BASE_URL}/group-members/${groupId}`);
    const result = await response.json();

    if (!result.success || result.data.length === 0) {
      box.innerHTML = `<div class="message error">此群組沒有啟用中的成員</div>`;
      return;
    }

    box.innerHTML = "";

    result.data.forEach((member) => {
      box.innerHTML += `
        <div class="member-card">
          <div class="member-name">${member.name}</div>
          <div class="member-info">職稱：${member.title}</div>
          <div class="member-info">員工編號：${member.emp_no}</div>
          <div class="member-info">EMP_ID：${member.emp_id}</div>

          <button class="small-btn danger" onclick="disableMember('${groupId}', '${member.emp_no}')">
            停用成員
          </button>
        </div>
      `;
    });
  } catch (error) {
    box.innerHTML = `<div class="message error">載入成員失敗：${error.message}</div>`;
  } finally {
    setButtonLoading(button, false);
  }
}

async function disableMember(groupId, empNo) {
  if (!confirm(`確定要停用員工 ${empNo} 嗎？`)) return;

  const result = await patchJson("/admin/members/disable", {
    group_id: groupId,
    emp_no: empNo,
  });

  if (result.success) {
    alert(result.message || "成員已停用");
    await loadDisableMembers();
  } else {
    alert(result.message || "停用成員失敗");
  }
}

async function enableGroup(groupId) {
  if (!confirm(`確定要啟用群組 ${groupId} 嗎？`)) return;

  const result = await patchJson("/admin/groups/enable", {
    group_id: groupId,
  });

  if (result.success) {
    alert(result.message || "群組已啟用");
    await loadOverview();
    await loadGroupsToAllSelects();
  } else {
    alert(result.message || "啟用群組失敗");
  }
}

async function enableMember(groupId, empNo) {
  if (!confirm(`確定要啟用員工 ${empNo} 嗎？`)) return;

  const result = await patchJson("/admin/members/enable", {
    group_id: groupId,
    emp_no: empNo,
  });

  if (result.success) {
    alert(result.message || "成員已啟用");
    await loadOverview();
  } else {
    alert(result.message || "啟用成員失敗");
  }
}

async function disableGroupFromOverview(groupId) {
  if (!confirm(`確定要停用群組 ${groupId} 嗎？`)) return;

  const result = await patchJson("/admin/groups/disable", {
    group_id: groupId,
  });

  if (result.success) {
    alert(result.message || "群組已停用");
    await loadOverview();
    await loadGroupsToAllSelects();
  } else {
    alert(result.message || "停用群組失敗");
  }
}

async function disableMemberFromOverview(groupId, empNo) {
  if (!confirm(`確定要停用員工 ${empNo} 嗎？`)) return;

  const result = await patchJson("/admin/members/disable", {
    group_id: groupId,
    emp_no: empNo,
  });

  if (result.success) {
    alert(result.message || "成員已停用");
    await loadOverview();
  } else {
    alert(result.message || "停用成員失敗");
  }
}

async function patchJson(path, body) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  return await response.json();
}

async function clearMembersCache() {
  if (!confirm("確定要更新群組快取嗎？")) {
    return;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/admin/clear-cache`);

    const result = await response.json();

    if (result.success) {
      alert("群組快取已更新，下次前台會重新讀取最新成員資料");
    } else {
      alert(result.message || "更新失敗");
    }
  } catch (error) {
    alert("更新失敗：" + error.message);
  }
}
