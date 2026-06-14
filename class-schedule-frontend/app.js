const API_BASE_URL = "https://class-schedule-gps-api.vercel.app";

document.addEventListener("DOMContentLoaded", async () => {
  const today = new Date();

  document.getElementById("datePicker").value = today
    .toISOString()
    .split("T")[0];

  updateCurrentDateText();

  await loadGroups();

  document.getElementById("groupSelect").addEventListener("change", loadRoster);

  document.getElementById("datePicker").addEventListener("change", () => {
    updateCurrentDateText();
    loadRoster();
  });
});

// 更新目前日期文字
function updateCurrentDateText() {
  const date = document.getElementById("datePicker").value;
  const box = document.getElementById("currentDateBox");
  const text = document.getElementById("currentDateText");

  if (!date) {
    box.classList.add("hidden");
    text.textContent = "";
    return;
  }

  text.textContent = date;
  box.classList.remove("hidden");
}

// 讀取群組
async function loadGroups() {
  const select = document.getElementById("groupSelect");
  const container = document.getElementById("employeeList");

  select.innerHTML = '<option value="">群組載入中...</option>';

  try {
    const response = await fetch(`${API_BASE_URL}/groups`);
    const result = await response.json();

    if (!result.success) {
      select.innerHTML = '<option value="">群組載入失敗</option>';
      container.innerHTML = `<div class="message error">${result.message || "群組載入失敗"}</div>`;
      return;
    }

    select.innerHTML = '<option value="">請選擇群組</option>';

    if (!result.data || result.data.length === 0) {
      container.innerHTML = `<div class="message error">目前沒有啟用中的群組</div>`;
      return;
    }

    result.data.forEach((group) => {
      select.innerHTML += `
        <option value="${group.group_id}">
          ${group.group_name}
        </option>
      `;
    });
  } catch (error) {
    select.innerHTML = '<option value="">群組載入失敗</option>';
    container.innerHTML = `<div class="message error">群組載入失敗：${error.message}</div>`;
  }
}

// 讀取群組班表
async function loadRoster() {
  const groupId = document.getElementById("groupSelect").value;
  const date = document.getElementById("datePicker").value;
  const container = document.getElementById("employeeList");

  document.getElementById("summary").classList.add("hidden");

  if (!groupId) {
    container.innerHTML = "";
    return;
  }

  updateCurrentDateText();

  container.innerHTML = `<div class="message info">資料載入中...</div>`;

  try {
    const response = await fetch(
      `${API_BASE_URL}/roster/${groupId}?date=${date}`,
    );

    const result = await response.json();

    if (!result.success) {
      container.innerHTML = `<div class="message error">${result.message || "班表載入失敗"}</div>`;
      return;
    }

    if (!result.data || result.data.length === 0) {
      container.innerHTML = `<div class="message error">此群組目前沒有啟用中的成員</div>`;
      return;
    }

    renderRoster(result.data);
  } catch (error) {
    container.innerHTML = `<div class="message error">班表載入失敗：${error.message}</div>`;
  }
}

// 顯示卡片
function renderRoster(data) {
  const container = document.getElementById("employeeList");

  const scheduledCount = data.filter(
    (x) => x.scheduleStatus === "已排班",
  ).length;

  const actualWorkCount = data.filter(
    (x) => x.attendanceStatus === "已打卡",
  ).length;

  const fullLeaveCount = data.filter((x) => x.statusType === "leave").length;

  const partialLeaveCount = data.filter(
    (x) => x.statusType === "partial-leave",
  ).length;

  const leaveCountText = `${fullLeaveCount} / ${partialLeaveCount}`;

  const missingCardCount = data.filter(
    (x) => x.statusType === "abnormal",
  ).length;

  document.getElementById("summary").classList.remove("hidden");
  document.getElementById("scheduledCount").textContent = scheduledCount;
  document.getElementById("actualWorkCount").textContent = actualWorkCount;
  document.getElementById("leaveCount").textContent = leaveCountText;
  document.getElementById("missingCardCount").textContent = missingCardCount;

  container.innerHTML = "";

  // 排序
  data.sort((a, b) => {
    const getPriority = (item) => {
      if (item.statusType === "abnormal") return 1;
      if (item.statusType === "partial-leave") return 2;
      if (item.statusType === "leave") return 3;
      if (item.statusType === "normal") return 4;
      if (item.statusType === "off") return 5;
      return 5;
    };

    return getPriority(a) - getPriority(b);
  });

  data.forEach((emp, index) => {
    let statusClass = "status-normal";

    if (emp.statusType === "leave") {
      statusClass = "status-leave";
    }

    if (emp.statusType === "partial-leave") {
      statusClass = "status-partial-leave";
    }

    if (emp.statusType === "abnormal") {
      statusClass = "status-abnormal";
    }

    if (emp.statusType === "off") {
      statusClass = "status-off";
    }

    container.innerHTML += `
    <div class="employee-card ${emp.statusType}">
      
      <div class="employee-header employee-toggle"
           onclick="toggleDetail(${index})">

        <div class="employee-name">
          ${emp.name}
        </div>

        <div class="header-right">
          <div class="status-badge ${statusClass}">
            ${emp.displayStatus}
          </div>

          <div class="arrow" id="arrow-${index}">
            ▼
          </div>
        </div>
      </div>

      <div class="employee-detail hidden"
           id="detail-${index}">

        <div class="employee-title">
          ${emp.title}
        </div>

        <div class="row">
          <span>班別</span>
          <strong>${emp.shiftName}</strong>
        </div>

        <div class="row">
          <span>時間</span>
          <strong>
            ${emp.startTime || "-"}
            ~
            ${emp.endTime || "-"}
          </strong>
        </div>

        <div class="row">
          <span>打卡</span>
          <strong>${emp.attendanceStatus}</strong>
        </div>

        <div class="row">
          <span>請假</span>
          <strong>${emp.leaveStatus}</strong>
        </div>

        ${
          emp.abnormalReason
            ? `
            <div class="reason">
              ⚠ ${emp.abnormalReason}
            </div>
          `
            : ""
        }

        ${
          emp.leaveHours
            ? `
           <div class="leave-reason">
            請假時數：約 ${emp.leaveHours} 小時
          </div>
        `
            : ""
        }

        ${
          emp.leavePeriods && emp.leavePeriods.length > 0
            ? `
    <div class="leave-reason">
      請假區間：
      ${emp.leavePeriods
        .map((leave) => {
          return `${leave.startTime || ""} ～ ${leave.endTime || ""}`;
        })
        .join("、")}
    </div>
  `
            : ""
        }

${
  emp.currentWorkStatus
    ? `
    <div class="leave-reason">
      目前狀態：${emp.currentWorkStatus}
    </div>
  `
    : ""
}



        ${
          emp.leaveReason
            ? `
            <div class="leave-reason">
              請假原因：${emp.leaveReason}
            </div>
          `
            : ""
        }

      </div>

    </div>
  `;
  });
}

function toggleDetail(index) {
  const detail = document.getElementById(`detail-${index}`);

  const arrow = document.getElementById(`arrow-${index}`);

  detail.classList.toggle("hidden");

  if (detail.classList.contains("hidden")) {
    arrow.innerHTML = "▼";
  } else {
    arrow.innerHTML = "▲";
  }
}
