const config = require('../config');
const db = require('../database');
const logger = require('../utils/logger');

class LearningSystem {
  constructor() {
    this.enabled = config.learning.enabled;
    this.threshold = config.learning.successRateThreshold;
    this.minSamples = config.learning.minSamples;
    this.intelligence = config.intelligence;
  }

  // 分析对话情感
  async analyzeSentiment(message) {
    const lowerMsg = message.toLowerCase();

    // 检查积极关键词
    const positiveCount = this.intelligence.positiveKeywords.filter(
      k => lowerMsg.includes(k.toLowerCase())
    ).length;

    // 检查消极关键词
    const negativeCount = this.intelligence.negativeKeywords.filter(
      k => lowerMsg.includes(k.toLowerCase())
    ).length;

    if (positiveCount > negativeCount) return 'positive';
    if (negativeCount > positiveCount) return 'negative';
    return 'neutral';
  }

  // 判断对话是否成功
  async evaluateConversation(conversationId) {
    try {
      const conv = await db.get(
        'SELECT * FROM conversations WHERE id = ?',
        [conversationId]
      );

      if (!conv) return null;

      // 基于用户回复判断
      const sentiment = await this.analyzeSentiment(conv.message);

      // 成功标准：积极回应 + 特定关键词
      let success = false;

      if (sentiment === 'positive') {
        // 检查是否有成功指标
        const successIndicators = ['支付', '购买', '转账', '充值', '注册', '下载'];
        success = successIndicators.some(ind =>
          conv.message.toLowerCase().includes(ind.toLowerCase())
        );
      }

      // 失败标准：明显的负面反馈
      let failure = false;
      if (sentiment === 'negative') {
        const failureIndicators = ['骗子', '垃圾', '举报', '拉黑', '不感兴趣', '别发'];
        failure = failureIndicators.some(ind =>
          conv.message.toLowerCase().includes(ind.toLowerCase())
        );
      }

      // 更新对话记录
      await db.run(
        'UPDATE conversations SET success = ?, sentiment = ? WHERE id = ?',
        [success, sentiment, conversationId]
      );

      // 更新话术效果
      if (conv.response) {
        await this.updateScriptLearning(conv.response, success);
      }

      logger.debug(`对话评估: ${conversationId} | 成功: ${success} | 情感: ${sentiment}`);

      return { success, sentiment, failure };

    } catch (error) {
      logger.error('评估对话失败:', error);
      return null;
    }
  }

  // 更新话术学习
  async updateScriptLearning(script, success) {
    // 实际更新在 scriptManager 中处理
    const ScriptManager = require('./scriptManager');
    await ScriptManager.updateScriptResult(script, success);
  }

  // 生成学习报告
  async generateReport() {
    try {
      // 获取总体统计
      const total = await db.get('SELECT COUNT(*) as count FROM conversations');
      const success = await db.get('SELECT COUNT(*) as count FROM conversations WHERE success = 1');
      const bySentiment = await db.all(
        'SELECT sentiment, COUNT(*) as count FROM conversations GROUP BY sentiment'
      );

      // 获取最佳话术
      const bestScripts = await db.all(
        `SELECT script_type, script_content, success_rate, usage_count
         FROM script_stats
         WHERE usage_count >= ?
         ORDER BY success_rate DESC
         LIMIT 5`,
        [this.minSamples]
      );

      // 获取最差话术（需要优化）
      const worstScripts = await db.all(
        `SELECT script_type, script_content, success_rate, usage_count
         FROM script_stats
         WHERE usage_count >= ? AND success_rate < ?
         ORDER BY success_rate ASC
         LIMIT 5`,
        [this.minSamples, this.threshold]
      );

      const report = {
        summary: {
          totalConversations: total.count,
          successRate: total.count > 0 ? (success.count / total.count).toFixed(2) : 0,
          sentimentDistribution: bySentiment
        },
        bestPerforming: bestScripts,
        needOptimization: worstScripts,
        recommendations: this.generateRecommendations(bestScripts, worstScripts)
      };

      return report;

    } catch (error) {
      logger.error('生成学习报告失败:', error);
      return null;
    }
  }

  // 生成优化建议
  generateRecommendations(best, worst) {
    const recommendations = [];

    if (best.length > 0) {
      recommendations.push(`继续使用高效话术: "${best[0].script_content.substring(0, 30)}..." (成功率 ${(best[0].success_rate * 100).toFixed(1)}%)`);
    }

    if (worst.length > 0) {
      recommendations.push(`优化低效话术: ${worst.length}条话术成功率低于 ${(this.threshold * 100).toFixed(0)}%`);
    }

    return recommendations;
  }

  // 自动话术优化（基于学习结果）
  async autoOptimize() {
    if (!this.enabled) return null;

    try {
      // 找出需要改进的话术
      const underperforming = await db.all(
        `SELECT * FROM script_stats
         WHERE usage_count >= ? AND success_rate < ?
         ORDER BY usage_count DESC`,
        [this.minSamples, this.threshold]
      );

      const optimizations = [];

      for (const script of underperforming) {
        // 查找类似的高成功率话术
        const alternatives = await db.all(
          `SELECT script_content, success_rate FROM script_stats
           WHERE script_type = ? AND success_rate > ?
           ORDER BY success_rate DESC
           LIMIT 3`,
          [script.script_type, this.threshold]
        );

        if (alternatives.length > 0) {
          optimizations.push({
            original: script.script_content,
            replacement: alternatives[0].script_content,
            expectedImprovement: (alternatives[0].success_rate - script.success_rate).toFixed(2)
          });
        }
      }

      logger.info(`自动优化完成: 建议替换 ${optimizations.length} 条话术`);

      return optimizations;

    } catch (error) {
      logger.error('自动优化失败:', error);
      return null;
    }
  }

  // 识别试探消息
  isTestMessage(message) {
    const lowerMsg = message.toLowerCase().trim();
    return this.intelligence.testMessagePatterns.some(pattern =>
      lowerMsg === pattern.toLowerCase() ||
      lowerMsg.includes(pattern.toLowerCase())
    );
  }

  // 记录反馈（/good /bad）
  async recordFeedback(conversationId, feedbackType, reason = '') {
    try {
      await db.run(
        'INSERT INTO feedback (conversation_id, feedback_type, reason) VALUES (?, ?, ?)',
        [conversationId, feedbackType, reason]
      );

      // 更新相关话术
      const conv = await db.get(
        'SELECT response FROM conversations WHERE id = ?',
        [conversationId]
      );

      if (conv && conv.response) {
        const ScriptManager = require('./scriptManager');
        await ScriptManager.updateScriptResult(
          conv.response,
          feedbackType === 'good'
        );
      }

      logger.info(`反馈记录: ${conversationId} -> ${feedbackType}`);

      return { success: true };

    } catch (error) {
      logger.error('记录反馈失败:', error);
      return { success: false, error: error.message };
    }
  }
}

module.exports = new LearningSystem();
