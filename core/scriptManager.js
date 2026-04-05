const config = require('../config');
const db = require('../database');
const logger = require('../utils/logger');

class ScriptManager {
  constructor() {
    this.scripts = config.scripts;
    this.activeScripts = new Map();
  }

  // 获取适合场景的话术
  async getScript(scene, chatType = 'private', context = {}) {
    const scripts = chatType === 'private'
      ? this.scripts.private[scene]
      : this.scripts.group[scene];

    if (!scripts || scripts.length === 0) {
      return '您好！有什么可以帮助您的吗？';
    }

    // 根据成功率排序（如果启用了学习）
    if (config.learning.enabled) {
      const rankedScripts = await this.rankScriptsBySuccess(scene, scripts);
      return rankedScripts[0] || scripts[0];
    }

    // 随机选择
    return scripts[Math.floor(Math.random() * scripts.length)];
  }

  // 根据成功率排名话术
  async rankScriptsBySuccess(scene, scripts) {
    try {
      const stats = await db.all(
        'SELECT script_content, success_rate FROM script_stats WHERE script_type = ? ORDER BY success_rate DESC',
        [scene]
      );

      // 合并统计数据
      const rankedScripts = stats
        .filter(s => scripts.includes(s.script_content))
        .map(s => s.script_content);

      // 添加未统计过的新话术
      scripts.forEach(script => {
        if (!rankedScripts.includes(script)) {
          rankedScripts.push(script);
        }
      });

      return rankedScripts;

    } catch (error) {
      logger.error('话术排名失败:', error);
      return scripts;
    }
  }

  // 记录话术使用
  async recordScriptUsage(script, scriptType, context) {
    try {
      // 检查是否已存在
      const existing = await db.get(
        'SELECT * FROM script_stats WHERE script_content = ?',
        [script]
      );

      if (existing) {
        await db.run(
          'UPDATE script_stats SET usage_count = usage_count + 1 WHERE id = ?',
          [existing.id]
        );
      } else {
        await db.run(
          'INSERT INTO script_stats (script_type, script_content, usage_count) VALUES (?, ?, 1)',
          [scriptType, script]
        );
      }

      logger.debug(`话术使用记录: ${scriptType}`);

    } catch (error) {
      logger.error('记录话术使用失败:', error);
    }
  }

  // 更新话术成功/失败
  async updateScriptResult(script, success, responseTime = null) {
    try {
      const existing = await db.get(
        'SELECT * FROM script_stats WHERE script_content = ?',
        [script]
      );

      if (existing) {
        const updates = {
          success_count: success ? existing.success_count + 1 : existing.success_count,
          failure_count: success ? existing.failure_count : existing.failure_count + 1,
          usage_count: existing.usage_count
        };

        updates.success_rate = updates.success_count / updates.usage_count;

        await db.run(
          `UPDATE script_stats SET
            success_count = ?,
            failure_count = ?,
            success_rate = ?,
            avg_response_time = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
          [updates.success_count, updates.failure_count, updates.success_rate,
           responseTime, existing.id]
        );

        logger.info(`话术结果更新: ${success ? '成功' : '失败'} | 成功率: ${(updates.success_rate * 100).toFixed(1)}%`);
      }

    } catch (error) {
      logger.error('更新话术结果失败:', error);
    }
  }

  // 私聊话术流程
  async getPrivateConversationFlow(userId, step = 0, context = {}) {
    const flow = [
      { type: 'greeting', delay: 1000 },
      { type: 'pitch', delay: 3000 },
      { type: 'closing', delay: 5000 }
    ];

    if (step >= flow.length) {
      return null;
    }

    const current = flow[step];
    const script = await this.getScript(current.type, 'private', context);

    await this.recordScriptUsage(script, current.type, context);

    return {
      message: script,
      delay: current.delay,
      nextStep: step + 1,
      type: current.type
    };
  }

  // 群组话术
  async getGroupScript(type = 'announcement') {
    return this.getScript(type, 'group');
  }

  // 获取话术统计报告
  async getScriptStats(scriptType = null) {
    let sql = 'SELECT * FROM script_stats';
    let params = [];

    if (scriptType) {
      sql += ' WHERE script_type = ?';
      params.push(scriptType);
    }

    sql += ' ORDER BY success_rate DESC';

    return await db.all(sql, params);
  }

  // A/B 测试：比较两个话术版本
  async startABTest(scriptA, scriptB, scene) {
    const testId = `ab_${Date.now()}`;

    this.activeScripts.set(testId, {
      scriptA,
      scriptB,
      scene,
      countA: 0,
      countB: 0,
      successA: 0,
      successB: 0,
      startTime: Date.now()
    });

    logger.info(`A/B 测试开始: ${testId}`);
    return testId;
  }

  // 获取 A/B 测试话术
  async getABTestScript(testId) {
    const test = this.activeScripts.get(testId);
    if (!test) return null;

    // 随机分配
    const useA = Math.random() < 0.5;
    if (useA) {
      test.countA++;
    } else {
      test.countB++;
    }

    return {
      message: useA ? test.scriptA : test.scriptB,
      variant: useA ? 'A' : 'B',
      testId
    };
  }
}

module.exports = new ScriptManager();
