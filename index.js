const MarketingBot = require('./bot');

const bot = new MarketingBot();

// 启动
bot.start().catch(err => {
  console.error('启动失败:', err);
  process.exit(1);
});
