const axios = require('axios');
const config = require('../config');
const db = require('../database');
const logger = require('../utils/logger');

class SMSService {
  constructor() {
    this.providers = config.smsProviders.filter(p => p.enabled);
    this.currentProviderIndex = 0;
  }

  // 获取当前最佳供应商（基于成功率）
  getBestProvider() {
    return this.providers
      .filter(p => p.enabled)
      .sort((a, b) => b.successRate - a.successRate)[0];
  }

  // 发送短信
  async sendSMS(phone, message, options = {}) {
    const provider = this.getBestProvider();

    if (!provider) {
      throw new Error('没有可用的短信供应商');
    }

    try {
      const response = await axios.post(provider.apiUrl, {
        apiKey: provider.apiKey,
        phone: phone,
        message: message,
        ...options
      }, {
        timeout: 10000
      });

      // 记录发送日志
      await db.run(
        'INSERT INTO sms_logs (provider, phone, message, status, response, cost) VALUES (?, ?, ?, ?, ?, ?)',
        [provider.name, phone, message, 'success', JSON.stringify(response.data), response.data.cost || 0]
      );

      logger.info(`短信发送成功 [${provider.name}]: ${phone}`);

      // 更新供应商成功率
      this.updateProviderSuccessRate(provider.name, true);

      return {
        success: true,
        provider: provider.name,
        messageId: response.data.messageId,
        cost: response.data.cost
      };

    } catch (error) {
      logger.error(`短信发送失败 [${provider.name}]:`, error.message);

      // 记录失败日志
      await db.run(
        'INSERT INTO sms_logs (provider, phone, message, status, response) VALUES (?, ?, ?, ?, ?)',
        [provider.name, phone, message, 'failed', error.message]
      );

      // 更新供应商成功率
      this.updateProviderSuccessRate(provider.name, false);

      // 自动切换到备用供应商
      if (options.retry !== false && this.providers.length > 1) {
        logger.info(`尝试使用备用供应商发送...`);
        // 临时禁用失败的供应商
        const failedProvider = this.providers.find(p => p.name === provider.name);
        if (failedProvider) {
          failedProvider.enabled = false;
          setTimeout(() => { failedProvider.enabled = true; }, 60000); // 1分钟后恢复
        }
        return this.sendSMS(phone, message, { ...options, retry: false });
      }

      throw error;
    }
  }

  // 批量发送短信
  async sendBulkSMS(phones, message, options = {}) {
    const results = {
      total: phones.length,
      success: 0,
      failed: 0,
      details: []
    };

    // 控制发送速率，避免被封
    const batchSize = options.batchSize || 10;
    const delay = options.delay || 1000;

    for (let i = 0; i < phones.length; i += batchSize) {
      const batch = phones.slice(i, i + batchSize);

      const batchResults = await Promise.all(
        batch.map(phone =>
          this.sendSMS(phone, message, options)
            .then(result => ({ phone, success: true, ...result }))
            .catch(error => ({ phone, success: false, error: error.message }))
        )
      );

      batchResults.forEach(result => {
        results.details.push(result);
        if (result.success) {
          results.success++;
        } else {
          results.failed++;
        }
      });

      // 批次间延迟
      if (i + batchSize < phones.length) {
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    logger.info(`批量发送完成: ${results.success}/${results.total}`);
    return results;
  }

  // 更新供应商成功率
  async updateProviderSuccessRate(providerName, success) {
    // 实际实现需要查询数据库统计
    const provider = this.providers.find(p => p.name === providerName);
    if (provider) {
      // 简单移动平均
      provider.successRate = provider.successRate * 0.9 + (success ? 0.1 : 0);
    }
  }

  // 获取供应商状态
  getProviderStatus() {
    return this.providers.map(p => ({
      name: p.name,
      enabled: p.enabled,
      successRate: p.successRate.toFixed(2),
      priority: p.priority
    }));
  }
}

module.exports = new SMSService();
