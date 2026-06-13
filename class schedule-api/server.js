const express = require("express");
console.log("目前執行版本：2026-部分請假-currentWorkStatus-v1");
const cors = require("cors");
const { query } = require("./db");

const app = express();

app.use(cors());
app.use(express.json());

const SHEET_API_URL =
  "https://script.google.com/macros/s/AKfycbx7oqXeW2xNwD8X43w_1SjE2p-D2DRzFZoE0VT6VoURAaZnLmiR9eYPN2gKh0A-pfcm/exec";

let membersCache = null;
let membersCacheTime = 0;

const MEMBERS_CACHE_TTL = 24 * 60 * 60 * 1000; //24小時

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "班表 API 啟動成功",
  });
});

// 取得群組清單
app.get("/groups", async (req, res) => {
  try {
    const response = await fetch(`${SHEET_API_URL}?action=groups`);
    const result = await response.json();

    const groups = result
      .filter((item) => item.enabled === true)
      .sort((a, b) => a.sort_order - b.sort_order);

    res.json({
      success: true,
      count: groups.length,
      data: groups,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "讀取群組失敗",
      error: error.message,
    });
  }
});

// 取得指定群組成員
app.get("/group-members/:groupId", async (req, res) => {
  try {
    const groupId = req.params.groupId;

    const response = await fetch(`${SHEET_API_URL}?action=members`);
    const result = await response.json();

    const members = result
      .filter((item) => item.enabled === true && item.group_id === groupId)
      .sort((a, b) => a.sort_order - b.sort_order);

    res.json({
      success: true,
      groupId: groupId,
      count: members.length,
      data: members,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "讀取群組成員失敗",
      error: error.message,
    });
  }
});

// 將 YYYY-MM-DD HH:mm:ss 轉成可比較的時間
function parseDateTime(value) {
  if (!value) return null;

  if (value instanceof Date) {
    return value.getTime();
  }

  const text = String(value);
  const match = text.match(
    /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/,
  );

  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || 0);

  return Date.UTC(year, month, day, hour, minute, second);
}

// 建立班表開始/結束時間
function buildShiftTime(date, timeText, addDay = false) {
  if (!date || !timeText) return null;

  const dateMatch = String(date).match(/(\d{4})-(\d{2})-(\d{2})/);
  const timeMatch = String(timeText).match(/(\d{2}):(\d{2})/);

  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]) - 1;
  const day = Number(dateMatch[3]) + (addDay ? 1 : 0);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  return Date.UTC(year, month, day, hour, minute, 0);
}

// 計算兩段時間重疊幾分鐘
function getOverlapMinutes(startA, endA, startB, endB) {
  if (!startA || !endA || !startB || !endB) return 0;

  const start = Math.max(startA, startB);
  const end = Math.min(endA, endB);

  if (end <= start) return 0;

  return Math.round((end - start) / 1000 / 60);
}

// 扣除固定午休時間 12:00～13:00
function deductLunchBreakMinutes(date, startTime, endTime, minutes) {
  if (!date || !startTime || !endTime || !minutes) return minutes;

  const lunchStart = buildShiftTime(date, "12:00", false);
  const lunchEnd = buildShiftTime(date, "13:00", false);

  const lunchOverlapMinutes = getOverlapMinutes(
    startTime,
    endTime,
    lunchStart,
    lunchEnd,
  );

  const result = minutes - lunchOverlapMinutes;

  return result > 0 ? result : 0;
}

// 取得台灣今天日期 YYYY-MM-DD
function getTaipeiToday() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// 取得台灣現在時間，轉成可比較時間
function getTaipeiNowComparable() {
  const text = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date());

  return parseDateTime(text);
}

// 將 2026-05-29 08:30:00 顯示成 08:30
function formatTimeOnly(value) {
  if (!value) return "";

  const text = String(value);
  const match = text.match(/(\d{2}):(\d{2})/);

  if (!match) return text;

  return `${match[1]}:${match[2]}`;
}

// 取得群組當日班表總覽：批次查詢版
app.get("/roster/:groupId", async (req, res) => {
  try {
    console.time("roster");

    const groupId = req.params.groupId;
    const date = req.query.date;

    if (!date) {
      return res.status(400).json({
        success: false,
        message: "請提供 date，例如：/roster/G01?date=2026-04-01",
      });
    }

    console.time("members");

    let memberResult;

    const now = Date.now();

    if (membersCache && now - membersCacheTime < MEMBERS_CACHE_TTL) {
      memberResult = membersCache;
      console.log("members cache hit");
    } else {
      const memberResponse = await fetch(`${SHEET_API_URL}?action=members`);
      memberResult = await memberResponse.json();

      membersCache = memberResult;
      membersCacheTime = now;

      console.log("members cache miss");
    }

    console.timeEnd("members");

    const members = memberResult
      .filter((item) => item.enabled === true && item.group_id === groupId)
      .sort((a, b) => a.sort_order - b.sort_order);

    if (members.length === 0) {
      console.timeEnd("roster");

      return res.json({
        success: true,
        groupId,
        date,
        count: 0,
        data: [],
      });
    }

    const empIds = members.map((member) => member.emp_id);
    const placeholders = empIds.map(() => "?").join(",");

    console.time("schedule");
    const scheduleResult = await query(
      `
      SELECT
        CAST(w.EMP_ID AS CHAR) AS EMP_ID,
        DATE_FORMAT(w.WORK_DATE, '%Y-%m-%d') AS WORK_DATE,
        CAST(w.SHIFT_ID AS CHAR) AS SHIFT_ID,
        s.SHIFT_NAME,
        w.WORK_HOURS,
        w.REAL_HOURS
      FROM am_emp_worktime w
      LEFT JOIN am_shift s
        ON w.SHIFT_ID = s.SHIFT_ID
      WHERE w.EMP_ID IN (${placeholders})
        AND w.WORK_DATE = ?
    `,
      [...empIds, date],
    );
    console.timeEnd("schedule");

    console.time("attendance");

    const attendanceResult = await query(
      `
  SELECT
    CAST(EMP_ID AS CHAR) AS EMP_ID,
    DATE_FORMAT(CARD_DATETIME, '%Y-%m-%d %H:%i:%s') AS CARD_DATETIME,
    CARD_TYPE
  FROM am_emp_carddata
  WHERE EMP_ID IN (${placeholders})
    AND CARD_DATETIME BETWEEN ? AND ?
  ORDER BY EMP_ID ASC, CARD_DATETIME ASC
`,
      [...empIds, `${date} 00:00:00`, `${date} 23:59:59`],
    );

    console.timeEnd("attendance");

    console.time("leave");

    const leaveResult = await query(
      `
  SELECT
    CAST(EMP_ID AS CHAR) AS EMP_ID,
    CAST(LEAVEITEM_ID AS CHAR) AS LEAVEITEM_ID,
    DATE_FORMAT(LEAVE_START, '%Y-%m-%d %H:%i:%s') AS LEAVE_START,
    DATE_FORMAT(LEAVE_END, '%Y-%m-%d %H:%i:%s') AS LEAVE_END,
    REASON
  FROM am_emp_leave
  WHERE EMP_ID IN (${placeholders})
    AND LEAVE_START <= ?
    AND LEAVE_END >= ?
  ORDER BY EMP_ID ASC, LEAVE_START ASC
`,
      [...empIds, `${date} 23:59:59`, `${date} 00:00:00`],
    );

    console.timeEnd("leave");

    const scheduleMap = {};
    const attendanceMap = {};
    const leaveMap = {};

    for (const schedule of scheduleResult) {
      scheduleMap[String(schedule.EMP_ID)] = schedule;
    }

    for (const attendance of attendanceResult) {
      const empId = String(attendance.EMP_ID);

      if (!attendanceMap[empId]) {
        attendanceMap[empId] = [];
      }

      attendanceMap[empId].push(attendance);
    }

    for (const leave of leaveResult) {
      const empId = String(leave.EMP_ID);

      if (!leaveMap[empId]) {
        leaveMap[empId] = [];
      }

      leaveMap[empId].push(leave);
    }

    const roster = members.map((member) => {
      const empId = String(member.emp_id);

      const schedule = scheduleMap[empId];
      const attendanceList = attendanceMap[empId] || [];
      const leaveList = leaveMap[empId] || [];

      let shiftName = "未排班";
      let startTime = "";
      let endTime = "";
      let workHours = "";
      let realHours = "";
      let scheduleStatus = "未排班";

      if (schedule) {
        const rawShiftName = schedule.SHIFT_NAME || "";
        const timeMatch = rawShiftName.match(/(\d{4})-(\d{4})/);

        if (timeMatch) {
          startTime = timeMatch[1].slice(0, 2) + ":" + timeMatch[1].slice(2, 4);
          endTime = timeMatch[2].slice(0, 2) + ":" + timeMatch[2].slice(2, 4);
        }

        shiftName = rawShiftName.replace(/\(.*?\)/g, "");
        workHours = schedule.WORK_HOURS;
        realHours = schedule.REAL_HOURS;
        scheduleStatus = "已排班";
      }

      let attendanceStatus = "無打卡資料";
      let firstCardTime = "";
      let lastCardTime = "";

      if (attendanceList.length > 0) {
        attendanceStatus = "已打卡";
        firstCardTime = attendanceList[0].CARD_DATETIME;
        lastCardTime = attendanceList[attendanceList.length - 1].CARD_DATETIME;
      }

      let leaveStatus = "未請假";
      let leaveItemId = "";
      let leaveStart = "";
      let leaveEnd = "";
      let leaveReason = "";
      let leaveHours = 0;

      const hasLeave = leaveList.length > 0;
      const hasAttendance = attendanceList.length > 0;

      let isFullDayLeave = false;
      let isPartialLeave = false;

      let leavePeriods = [];
      let currentWorkStatus = "";
      let currentWorkStatusType = "";

      if (hasLeave) {
        leaveItemId = leaveList.map((item) => item.LEAVEITEM_ID).join("、");
        leaveStart = leaveList.map((item) => item.LEAVE_START).join("、");
        leaveEnd = leaveList.map((item) => item.LEAVE_END).join("、");
        leaveReason = leaveList
          .map((item) => item.REASON || "")
          .filter(Boolean)
          .join("、");

        leavePeriods = leaveList.map((item) => {
          return {
            leaveItemId: item.LEAVEITEM_ID || "",
            start: item.LEAVE_START || "",
            end: item.LEAVE_END || "",
            startTime: formatTimeOnly(item.LEAVE_START),
            endTime: formatTimeOnly(item.LEAVE_END),
            reason: item.REASON || "",
          };
        });

        if (scheduleStatus === "已排班" && startTime && endTime) {
          const shiftStart = buildShiftTime(date, startTime, false);
          let shiftEnd = buildShiftTime(date, endTime, false);

          if (shiftEnd <= shiftStart) {
            shiftEnd = buildShiftTime(date, endTime, true);
          }

          const shiftMinutes = Math.round((shiftEnd - shiftStart) / 1000 / 60);

          // 扣掉午休後的實際工作分鐘數
          const workMinutes = deductLunchBreakMinutes(
            date,
            shiftStart,
            shiftEnd,
            shiftMinutes,
          );

          let leaveMinutes = 0;

          for (const leaveItem of leaveList) {
            const leaveStartTime = parseDateTime(leaveItem.LEAVE_START);
            const leaveEndTime = parseDateTime(leaveItem.LEAVE_END);

            let overlapMinutes = getOverlapMinutes(
              shiftStart,
              shiftEnd,
              leaveStartTime,
              leaveEndTime,
            );

            overlapMinutes = deductLunchBreakMinutes(
              date,
              leaveStartTime,
              leaveEndTime,
              overlapMinutes,
            );

            leaveMinutes += overlapMinutes;
          }

          if (leaveMinutes > workMinutes) {
            leaveMinutes = workMinutes;
          }

          leaveHours = Math.round((leaveMinutes / 60) * 10) / 10;

          // 整日請假要跟「實際工作分鐘數」比，不是跟班表總分鐘數比
          isFullDayLeave = workMinutes > 0 && leaveMinutes >= workMinutes - 1;
          isPartialLeave = leaveMinutes > 0 && !isFullDayLeave;
        } else {
          isPartialLeave = true;
        }

        if (isFullDayLeave && !hasAttendance) {
          leaveStatus = "請假";
        } else {
          leaveStatus = "部分請假";
        }
      }

      let displayStatus = "已有打卡";
      let statusType = "normal";
      let isAbnormal = false;
      let abnormalReason = "";

      if (scheduleStatus === "未排班") {
        displayStatus = "未排班";
        statusType = "off";
      } else if (hasLeave && hasAttendance) {
        displayStatus = "部分請假";
        statusType = "partial-leave";
      } else if (hasLeave && isFullDayLeave && !hasAttendance) {
        displayStatus = "請假";
        statusType = "leave";
      } else if (hasLeave && isPartialLeave && !hasAttendance) {
        displayStatus = "無打卡資料";
        statusType = "abnormal";
        isAbnormal = true;
        abnormalReason = "有部分請假，但目前無打卡資料";
      } else if (
        scheduleStatus === "已排班" &&
        attendanceStatus === "無打卡資料"
      ) {
        displayStatus = "無打卡資料";
        statusType = "abnormal";
        isAbnormal = true;
        abnormalReason = "有排班但無打卡資料";
      }

      const today = getTaipeiToday();
      const nowTime = getTaipeiNowComparable();

      if (date < today) {
        currentWorkStatus = "歷史日期，不判斷目前狀態";
        currentWorkStatusType = "not-today";
      } else if (date > today) {
        currentWorkStatus = "未來日期，尚無即時狀態";
        currentWorkStatusType = "not-today";
      } else if (scheduleStatus === "未排班") {
        currentWorkStatus = "今日未排班";
        currentWorkStatusType = "off";
      } else if (scheduleStatus === "已排班" && startTime && endTime) {
        const shiftStart = buildShiftTime(date, startTime, false);
        let shiftEnd = buildShiftTime(date, endTime, false);

        if (shiftEnd <= shiftStart) {
          shiftEnd = buildShiftTime(date, endTime, true);
        }

        const isBeforeShift = nowTime < shiftStart;
        const isAfterShift = nowTime > shiftEnd;

        let isNowOnLeave = false;

        for (const leaveItem of leaveList) {
          const leaveStartTime = parseDateTime(leaveItem.LEAVE_START);
          const leaveEndTime = parseDateTime(leaveItem.LEAVE_END);

          if (
            leaveStartTime &&
            leaveEndTime &&
            nowTime >= leaveStartTime &&
            nowTime <= leaveEndTime
          ) {
            isNowOnLeave = true;
            break;
          }
        }

        if (isBeforeShift) {
          currentWorkStatus = "尚未到班表時間";
          currentWorkStatusType = "before-shift";
        } else if (isAfterShift) {
          currentWorkStatus = "已過班表時間";
          currentWorkStatusType = "after-shift";
        } else if (isNowOnLeave) {
          currentWorkStatus = "目前請假中";
          currentWorkStatusType = "on-leave-now";
        } else if (hasAttendance) {
          currentWorkStatus = "目前已有打卡資料";
          currentWorkStatusType = "has-card-data";
        } else if (hasLeave) {
          currentWorkStatus = "目前非請假時段，尚未取得打卡資料";
          currentWorkStatusType = "missing-card-data";
        } else {
          currentWorkStatus = "目前尚未取得打卡資料";
          currentWorkStatusType = "missing-card-data";
        }
      }

      return {
        groupId,
        empNo: member.emp_no,
        empId: member.emp_id,
        name: member.name,
        title: member.title,
        date,

        shiftName,
        startTime,
        endTime,
        workHours,
        realHours,
        scheduleStatus,

        attendanceStatus,
        firstCardTime,
        lastCardTime,

        leaveStatus,
        leaveItemId,
        leaveStart,
        leaveEnd,
        leaveReason,
        leaveHours,
        leavePeriods,
        isFullDayLeave,
        isPartialLeave,
        currentWorkStatus,
        currentWorkStatusType,

        displayStatus,
        statusType,
        isAbnormal,
        abnormalReason,

        sortOrder: member.sort_order,
      };
    });

    roster.sort((a, b) => {
      if (a.isAbnormal && !b.isAbnormal) return -1;
      if (!a.isAbnormal && b.isAbnormal) return 1;
      return a.sortOrder - b.sortOrder;
    });

    console.timeEnd("roster");

    res.json({
      success: true,
      version: "roster-currentWorkStatus-v2",
      groupId,
      date,
      count: roster.length,
      data: roster,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "讀取群組班表總覽失敗",
      error: error.message,
    });
  }
});

// 後台：建立群組
app.post("/admin/groups", async (req, res) => {
  try {
    const { group_id, group_name, sort_order } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "createGroup",
        group_id,
        group_name,
        sort_order,
      }),
    });

    const result = await response.json();

    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "建立群組失敗",
      error: error.message,
    });
  }
});

// 後台：新增成員到群組
app.post("/admin/members", async (req, res) => {
  try {
    const { group_id, emp_no, emp_id, name, title, sort_order } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "addMember",
        group_id,
        emp_no,
        emp_id,
        name,
        title,
        sort_order,
      }),
    });

    const result = await response.json();

    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "新增成員失敗",
      error: error.message,
    });
  }
});

// 後台：修改群組成員
app.put("/admin/members", async (req, res) => {
  try {
    const { group_id, emp_no, name, title, sort_order } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "updateMember",
        group_id,
        emp_no,
        name,
        title,
        sort_order,
      }),
    });

    const result = await response.json();
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "修改成員失敗",
      error: error.message,
    });
  }
});

// 後台：停用群組成員
app.patch("/admin/members/disable", async (req, res) => {
  try {
    const { group_id, emp_no } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "disableMember",
        group_id,
        emp_no,
      }),
    });

    const result = await response.json();
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "停用成員失敗",
      error: error.message,
    });
  }
});

// 後台：停用群組
app.patch("/admin/groups/disable", async (req, res) => {
  try {
    const { group_id } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "disableGroup",
        group_id,
      }),
    });

    const result = await response.json();
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "停用群組失敗",
      error: error.message,
    });
  }
});

// 後台：取得全部群組，包含停用
app.get("/admin/all-groups", async (req, res) => {
  try {
    const response = await fetch(`${SHEET_API_URL}?action=allGroups`);
    const result = await response.json();

    res.json({
      success: true,
      count: result.length,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "讀取全部群組失敗",
      error: error.message,
    });
  }
});

// 後台：取得全部成員，包含停用
app.get("/admin/all-members", async (req, res) => {
  try {
    const response = await fetch(`${SHEET_API_URL}?action=allMembers`);
    const result = await response.json();

    res.json({
      success: true,
      count: result.length,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "讀取全部成員失敗",
      error: error.message,
    });
  }
});

// 後台：修改群組名稱與排序
app.put("/admin/groups", async (req, res) => {
  try {
    const { group_id, group_name, sort_order } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "updateGroup",
        group_id,
        group_name,
        sort_order,
      }),
    });

    const result = await response.json();
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "修改群組失敗",
      error: error.message,
    });
  }
});

// 後台：啟用群組
app.patch("/admin/groups/enable", async (req, res) => {
  try {
    const { group_id } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "enableGroup",
        group_id,
      }),
    });

    const result = await response.json();
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "啟用群組失敗",
      error: error.message,
    });
  }
});

// 後台：啟用成員
app.patch("/admin/members/enable", async (req, res) => {
  try {
    const { group_id, emp_no } = req.body;

    const response = await fetch(SHEET_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "enableMember",
        group_id,
        emp_no,
      }),
    });

    const result = await response.json();
    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "啟用成員失敗",
      error: error.message,
    });
  }
});

// 手動清除 members 快取
app.get("/admin/clear-cache", (req, res) => {
  membersCache = null;
  membersCacheTime = 0;

  console.log("members cache cleared");

  res.json({
    success: true,
    message: "Members 快取已清除",
  });
});

// 測試資料庫連線
app.get("/test-db", async (req, res) => {
  try {
    const result = await query("SELECT NOW() AS db_time");

    res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 測試員工資料
app.get("/test-emp", async (req, res) => {
  try {
    const result = await query(`
      SELECT
        CAST(EMP_ID AS CHAR) AS EMP_ID,
        EMP_NO
      FROM am_emp_carddata
      LIMIT 10
    `);

    res.json({
      success: true,
      count: result.length,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 用員工編號查單一員工
app.get("/employee/:empNo", async (req, res) => {
  try {
    const empNo = req.params.empNo;

    const result = await query(
      `
      SELECT
        CAST(EMP_ID AS CHAR) AS EMP_ID,
        EMP_NO
      FROM am_emp_carddata
      WHERE EMP_NO = ?
      LIMIT 1
    `,
      [empNo],
    );

    if (result.length === 0) {
      return res.json({
        success: false,
        message: "查無此員工編號",
      });
    }

    res.json({
      success: true,
      data: result[0],
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 員工完整資料
app.get("/employee-detail/:empNo", async (req, res) => {
  try {
    const empNo = req.params.empNo;

    const result = await query(
      `
      SELECT
        CAST(a.EMP_ID AS CHAR) AS EMP_ID,
        a.EMP_NO,
        CAST(a.CO_ID AS CHAR) AS CO_ID,
        o.CO_CODE,
        o.CO_NAME
      FROM am_emp_carddata a
      LEFT JOIN os_company o
        ON a.CO_ID = o.CO_ID
      WHERE a.EMP_NO = ?
      LIMIT 1
    `,
      [empNo],
    );

    if (result.length === 0) {
      return res.json({
        success: false,
        message: "查無資料",
      });
    }

    res.json({
      success: true,
      data: result[0],
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 查員工班表
app.get("/schedule/:empId", async (req, res) => {
  try {
    const empId = req.params.empId;

    const result = await query(
      `
      SELECT
        DATE_FORMAT(w.WORK_DATE, '%Y-%m-%d') AS WORK_DATE,
        CAST(w.SHIFT_ID AS CHAR) AS SHIFT_ID,
        s.SHIFT_NAME,
        w.WORK_HOURS,
        w.REAL_HOURS
      FROM am_emp_worktime w
      LEFT JOIN am_shift s
        ON w.SHIFT_ID = s.SHIFT_ID
      WHERE w.EMP_ID = ?
        AND w.WORK_DATE BETWEEN ? AND ?
      ORDER BY w.WORK_DATE ASC
    `,
      [empId, "2026-04-01", "2026-04-30"],
    );

    const data = result.map((item) => {
      const rawShiftName = item.SHIFT_NAME || "";
      let startTime = "";
      let endTime = "";

      const timeMatch = rawShiftName.match(/(\d{4})-(\d{4})/);

      if (timeMatch) {
        startTime = timeMatch[1].slice(0, 2) + ":" + timeMatch[1].slice(2, 4);
        endTime = timeMatch[2].slice(0, 2) + ":" + timeMatch[2].slice(2, 4);
      }

      return {
        date: item.WORK_DATE,
        shiftId: item.SHIFT_ID,
        shiftName: rawShiftName.replace(/\(.*?\)/g, ""),
        startTime,
        endTime,
        workHours: item.WORK_HOURS,
        realHours: item.REAL_HOURS,
      };
    });

    res.json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 查打卡紀錄
app.get("/attendance/:empId", async (req, res) => {
  try {
    const empId = req.params.empId;

    const result = await query(
      `
      SELECT
        WORK_DATE,
        CARD_DATETIME,
        CARD_TYPE,
        CAST(SHIFT_ID AS CHAR) AS SHIFT_ID
      FROM am_emp_carddata
      WHERE EMP_ID = ?
        AND CARD_DATETIME BETWEEN ? AND ?
      ORDER BY CARD_DATETIME ASC
    `,
      [empId, "2026-04-01 00:00:00", "2026-04-30 23:59:59"],
    );

    res.json({
      success: true,
      count: result.length,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 測試請假資料表欄位
app.get("/test-leave-columns", async (req, res) => {
  try {
    const result = await query(`
      SHOW COLUMNS FROM am_emp_leave
    `);

    res.json({
      success: true,
      count: result.length,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "查詢請假欄位失敗",
      error: error.message,
    });
  }
});

// 查詢員工請假
app.get("/test-leave/:empId", async (req, res) => {
  try {
    const empId = req.params.empId;

    const result = await query(
      `
      SELECT
        CAST(EMP_ID AS CHAR) AS EMP_ID,
        CAST(LEAVEITEM_ID AS CHAR) AS LEAVEITEM_ID,
        LEAVE_START,
        LEAVE_END,
        REASON
      FROM am_emp_leave
      WHERE EMP_ID = ?
      ORDER BY LEAVE_START DESC
      LIMIT 20
    `,
      [empId],
    );

    res.json({
      success: true,
      count: result.length,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

if (process.env.NODE_ENV !== "production") {
  app.listen(3000, () => {
    console.log("伺服器啟動：http://localhost:3000");
  });
}

module.exports = app;
