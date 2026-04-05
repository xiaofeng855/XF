const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

module.exports = {
  // Bot 基础配置
  bot: {
    token: process.env.BOT_TOKEN,
    adminChatId: process.env.ADMIN_CHAT_ID,
    webhook: process.env.WEBHOOK_URL || null
  },

  // 短信供应商配置（支持多供应商自动切换）
  smsProviders: [
    {
      name: 'provider1',
      apiKey: process.env.SMS_API_KEY_1,
      apiUrl: process.env.SMS_API_URL_1,
      enabled: true,
      successRate: 1.0,
      priority: 1
    },
    {
      name: 'provider2',
      apiKey: process.env.SMS_API_KEY_2,
      apiUrl: process.env.SMS_API_URL_2,
      enabled: true,
      successRate: 1.0,
      priority: 2
    }
  ],

  // 广告代投配置
  adNetwork: {
    apiKey: process.env.AD_API_KEY,
    apiUrl: process.env.AD_API_URL,
    enabled: true
  },

  // 数据库配置
  database: {
    path: process.env.DB_PATH || './database/bot.db'
  },

  // 学习系统配置
  learning: {
    enabled: process.env.LEARNING_ENABLED === 'true',
    successRateThreshold: parseFloat(process.env.SUCCESS_RATE_THRESHOLD) || 0.3,
    minSamples: parseInt(process.env.MIN_SAMPLES_FOR_LEARNING) || 10,
    learningInterval: 3600000 // 1小时学习一次
  },

  // 智能交互配置
  intelligence: {
    iceBreakerEnabled: true,
    iceBreakerDelay: [30000, 120000], // 30秒到2分钟随机延迟
    testMessagePatterns: [
      '测试',
      'test',
      'hello',
      'hi',
      '你好'
    ],
    positiveKeywords: ['成功', '购买', '支付', '转账', '确认', 'ok', '好的'],
    negativeKeywords: ['垃圾', '骗子', '骚扰', '举报', 'fuck', 'shit', '滚']
  },

  // 话术配置
  scripts: {
    private: {
      greeting: [
        '您好！👋 欢迎了解我们的服务',
        'Hello! 对赚钱感兴趣吗？',
        '老板好！有一个好项目想跟您分享'
      ],
      pitch: [
        '我们提供高收益投资机会，月回报可达30%',
        '专业团队操盘，稳定盈利',
        '已有5000+用户成功获利'
      ],
      closing: [
        '机会难得，现在注册送100USDT',
        '限时优惠，名额有限',
        '立即行动，财富自由'
      ]
    },
    group: {
      announcement: [
        '📢 最新活动公告',
        '💰 今日收益排行榜',
        '🎉 恭喜用户XXX获得大奖'
      ],
      engagement: [
        '大家有什么问题可以问我',
        '群里经常有福利，记得关注',
        '想了解更多私聊我'
      ]
    }
  },

  // 日志配置
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    file: './logs/bot.log',
    maxSize: '10m',
    maxFiles: 5
  }
};
