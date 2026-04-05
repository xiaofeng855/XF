const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const config = require('../config');

class Database {
  constructor() {
    this.dbPath = path.resolve(config.database.path);
    this.db = null;
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(this.dbPath, (err) => {
        if (err) {
          console.error('数据库连接失败:', err);
          reject(err);
        } else {
          console.log('✅ 数据库已连接');
          this.initializeTables().then(() => resolve()).catch(reject);
        }
      });
    });
  }

  async initializeTables() {
    const tables = [
      // 用户表
      `CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT UNIQUE,
        username TEXT,
        first_name TEXT,
        last_name TEXT,
        phone TEXT,
        source TEXT,
        status TEXT DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // 对话记录表
      `CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        chat_type TEXT, -- private / group
        message TEXT,
        response TEXT,
        script_type TEXT, -- greeting / pitch / closing
        success BOOLEAN,
        sentiment TEXT, -- positive / negative / neutral
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // 话术效果统计表
      `CREATE TABLE IF NOT EXISTS script_stats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        script_type TEXT,
        script_content TEXT,
        usage_count INTEGER DEFAULT 0,
        success_count INTEGER DEFAULT 0,
        failure_count INTEGER DEFAULT 0,
        success_rate REAL DEFAULT 0,
        avg_response_time INTEGER,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // 广告活动表
      `CREATE TABLE IF NOT EXISTS campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        platform TEXT,
        budget REAL,
        spent REAL DEFAULT 0,
        clicks INTEGER DEFAULT 0,
        conversions INTEGER DEFAULT 0,
        status TEXT DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // 短信发送记录表
      `CREATE TABLE IF NOT EXISTS sms_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        provider TEXT,
        phone TEXT,
        message TEXT,
        status TEXT,
        response TEXT,
        cost REAL,
        sent_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // 学习反馈表
      `CREATE TABLE IF NOT EXISTS feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER,
        feedback_type TEXT, -- good / bad
        reason TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    ];

    for (const sql of tables) {
      await this.run(sql);
    }
    console.log('✅ 数据库表初始化完成');
  }

  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function(err) {
        if (err) reject(err);
        else resolve({ id: this.lastID, changes: this.changes });
      });
    });
  }

  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  }

  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  close() {
    return new Promise((resolve) => {
      if (this.db) {
        this.db.close(() => {
          console.log('数据库连接已关闭');
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}

module.exports = new Database();
