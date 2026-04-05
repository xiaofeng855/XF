const axios = require('axios');
const config = require('../config');
const db = require('../database');
const logger = require('../utils/logger');

class AdService {
  constructor() {
    this.apiKey = config.adNetwork.apiKey;
    this.apiUrl = config.adNetwork.apiUrl;
    this.enabled = config.adNetwork.enabled;
  }

  // 创建广告活动
  async createCampaign(params) {
    if (!this.enabled) {
      throw new Error('广告代投功能未启用');
    }

    const {
      name,
      platform,
      budget,
      targetAudience,
      creative,
      schedule
    } = params;

    try {
      const response = await axios.post(`${this.apiUrl}/create`, {
        apiKey: this.apiKey,
        name,
        platform, // telegram, facebook, etc.
        budget,
        targeting: targetAudience,
        creative,
        schedule
      });

      // 保存到本地数据库
      const result = await db.run(
        'INSERT INTO campaigns (name, platform, budget, status) VALUES (?, ?, ?, ?)',
        [name, platform, budget, 'active']
      );

      logger.info(`广告活动创建成功: ${name} (ID: ${result.id})`);

      return {
        success: true,
        campaignId: response.data.campaignId,
        localId: result.id,
        status: 'active'
      };

    } catch (error) {
      logger.error('创建广告活动失败:', error.message);
      throw error;
    }
  }

  // 获取广告活动状态
  async getCampaignStatus(campaignId) {
    try {
      const response = await axios.get(`${this.apiUrl}/status`, {
        params: {
          apiKey: this.apiKey,
          campaignId
        }
      });

      // 更新本地数据库
      await db.run(
        'UPDATE campaigns SET spent = ?, clicks = ?, conversions = ? WHERE id = ?',
        [response.data.spent, response.data.clicks, response.data.conversions, campaignId]
      );

      return response.data;

    } catch (error) {
      logger.error('获取广告状态失败:', error.message);
      throw error;
    }
  }

  // 自动优化广告
  async optimizeCampaign(campaignId) {
    try {
      // 获取活动数据
      const campaign = await db.get('SELECT * FROM campaigns WHERE id = ?', [campaignId]);

      if (!campaign) {
        throw new Error('广告活动不存在');
      }

      // 计算转化率
      const conversionRate = campaign.clicks > 0
        ? (campaign.conversions / campaign.clicks)
        : 0;

      // 根据数据自动调整
      const optimizations = [];

      // 如果点击率低，调整目标受众
      if (conversionRate < 0.01) {
        optimizations.push('调整目标受众定位');
      }

      // 如果转化率低，优化创意
      if (conversionRate < 0.05 && campaign.clicks > 100) {
        optimizations.push('优化广告创意');
      }

      // 如果花费超标，暂停或降低预算
      if (campaign.spent >= campaign.budget * 0.9) {
        await this.pauseCampaign(campaignId);
        optimizations.push('预算即将耗尽，已暂停活动');
      }

      logger.info(`广告活动 ${campaignId} 优化完成:`, optimizations);

      return {
        campaignId,
        conversionRate: conversionRate.toFixed(4),
        optimizations,
        status: campaign.status
      };

    } catch (error) {
      logger.error('优化广告活动失败:', error.message);
      throw error;
    }
  }

  // 暂停广告活动
  async pauseCampaign(campaignId) {
    try {
      await axios.post(`${this.apiUrl}/pause`, {
        apiKey: this.apiKey,
        campaignId
      });

      await db.run(
        'UPDATE campaigns SET status = ? WHERE id = ?',
        ['paused', campaignId]
      );

      logger.info(`广告活动已暂停: ${campaignId}`);
      return { success: true };

    } catch (error) {
      logger.error('暂停广告活动失败:', error.message);
      throw error;
    }
  }

  // 获取所有活动统计
  async getCampaignStats() {
    const campaigns = await db.all('SELECT * FROM campaigns ORDER BY created_at DESC');

    const totalSpent = campaigns.reduce((sum, c) => sum + c.spent, 0);
    const totalClicks = campaigns.reduce((sum, c) => sum + c.clicks, 0);
    const totalConversions = campaigns.reduce((sum, c) => sum + c.conversions, 0);

    return {
      total: campaigns.length,
      active: campaigns.filter(c => c.status === 'active').length,
      totalSpent,
      totalClicks,
      totalConversions,
      avgConversionRate: totalClicks > 0 ? (totalConversions / totalClicks).toFixed(4) : 0,
      campaigns
    };
  }
}

module.exports = new AdService();
