const { Telegraf, Markup } = require('telegraf');
const config = require('./config');
const db = require('./database');
const smsService = require('./services/sms');
const adService = require('./services/ad');
const scriptManager = require('./core/scriptManager');
const learning = require('./learning');
const logger = require('./utils/logger');

class MarketingBot {
  constructor() {
    this.bot = new Telegraf(config.bot.token);
    this.userSessions = new Map();
    this.setupMiddleware();
    this.setupCommands();
    this.setupHandlers();
  }

  // 设置中间件
  setupMiddleware() {
    // 日志记录
    this.bot.use((ctx, next) => {
      logger.debug(`[${ctx.updateType}] from ${ctx.from?.id}: ${ctx.message?.text?.substring(0, 50)}`);
      return next();
    });

    // 用户会话管理
    this.bot.use((ctx, next) => {
      if (ctx.from) {
        const userId = ctx.from.id;
        if (!this.userSessions.has(userId)) {
          this.userSessions.set(userId, {
            step: 0,
            context: {},
            lastMessage: null,
            conversationId: null
          });
        }
        ctx.session = this.userSessions.get(userId);
      }
      return next();
    });
  }

  // 设置命令
  setupCommands() {
    // 启动命令
    this.bot.command('start', async (ctx) => {
      await this.handleStart(ctx);
    });

    // 帮助命令
    this.bot.command('help', async (ctx) => {
      await ctx.reply(`
🤖 <b>营销助手 Bot 命令列表</b>

<b>用户命令:</b>
/good - 标记对话成功
/bad - 标记对话失败
/stats - 查看统计

<b>管理员命令:</b>
/sendmsg - 发送短信
/campaign - 创建广告活动
/export - 导出数据
/learn - 手动触发学习

<b>支持:</b>
@support
      `, { parse_mode: 'HTML' });
    });

    // 反馈命令 - /good
    this.bot.command('good', async (ctx) => {
      if (ctx.session.conversationId) {
        await learning.recordFeedback(ctx.session.conversationId, 'good', '用户标记成功');
        await ctx.reply('✅ 已记录为成功案例，感谢反馈！');
      } else {
        await ctx.reply('⚠️ 没有找到当前对话记录');
      }
    });

    // 反馈命令 - /bad
    this.bot.command('bad', async (ctx) => {
      if (ctx.session.conversationId) {
        await learning.recordFeedback(ctx.session.conversationId, 'bad', '用户标记失败');
        await ctx.reply('❌ 已记录为失败案例，我们会改进！');
      } else {
        await ctx.reply('⚠️ 没有找到当前对话记录');
      }
    });

    // 统计命令
    this.bot.command('stats', async (ctx) => {
      const stats = await learning.generateReport();
      await ctx.reply(`
📊 <b>营销统计报告</b>

总对话数: ${stats.summary.totalConversations}
成功率: ${(stats.summary.successRate * 100).toFixed(1)}%

<b>最佳话术:</b>
${stats.bestPerforming.slice(0, 3).map((s, i) =>
  `${i+1}. ${s.script_type} (${(s.success_rate * 100).toFixed(1)}%)`
).join('\n') || '暂无数据'}

<b>建议:</b>
${stats.recommendations.join('\n') || '暂无'}
      `, { parse_mode: 'HTML' });
    });

    // 管理员：发送短信
    this.bot.command('sendmsg', async (ctx) => {
      if (!this.isAdmin(ctx.from.id)) {
        return ctx.reply('❌ 权限不足');
      }

      const args = ctx.message.text.split(' ').slice(1);
      if (args.length < 2) {
        return ctx.reply('用法: /sendmsg <手机号> <消息内容>');
      }

      const [phone, ...msgParts] = args;
      const message = msgParts.join(' ');

      try {
        const result = await smsService.sendSMS(phone, message);
        await ctx.reply(`✅ 短信发送成功\n供应商: ${result.provider}\n费用: ${result.cost || 0}`);
      } catch (error) {
        await ctx.reply(`❌ 发送失败: ${error.message}`);
      }
    });

    // 管理员：创建广告活动
    this.bot.command('campaign', async (ctx) => {
      if (!this.isAdmin(ctx.from.id)) {
        return ctx.reply('❌ 权限不足');
      }

      const args = ctx.message.text.split(' ').slice(1);
      if (args.length < 3) {
        return ctx.reply('用法: /campaign <活动名> <平台> <预算>');
      }

      const [name, platform, budget] = args;

      try {
        const result = await adService.createCampaign({
          name,
          platform,
          budget: parseFloat(budget),
          targetAudience: { targeting: 'general' }
        });
        await ctx.reply(`✅ 广告活动创建成功\nID: ${result.campaignId}`);
      } catch (error) {
        await ctx.reply(`❌ 创建失败: ${error.message}`);
      }
    });

    // 管理员：触发学习
    this.bot.command('learn', async (ctx) => {
      if (!this.isAdmin(ctx.from.id)) {
        return ctx.reply('❌ 权限不足');
      }

      const optimizations = await learning.autoOptimize();
      if (optimizations && optimizations.length > 0) {
        await ctx.reply(`
🧠 <b>学习优化报告</b>

识别到 ${optimizations.length} 条需要优化的话术：

${optimizations.map((opt, i) =>
  `${i+1}. 预期提升: +${(opt.expectedImprovement * 100).toFixed(1)}%`
).join('\n')}
        `, { parse_mode: 'HTML' });
      } else {
        await ctx.reply('✅ 当前话术表现良好，无需优化');
      }
    });
  }

  // 设置消息处理器
  setupHandlers() {
    // 私聊消息处理
    this.bot.on('message', async (ctx) => {
      if (ctx.chat.type === 'private') {
        await this.handlePrivateMessage(ctx);
      } else if (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup') {
        await this.handleGroupMessage(ctx);
      }
    });

    // 错误处理
    this.bot.catch((err, ctx) => {
      logger.error('Bot 错误:', err);
    });
  }

  // 处理私聊消息
  async handlePrivateMessage(ctx) {
    const userMessage = ctx.message.text;
    const session = ctx.session;

    // 检查是否是试探消息
    if (learning.isTestMessage(userMessage)) {
      logger.debug(`用户 ${ctx.from.id} 发送了试探消息`);
    }

    // 记录对话
    const convResult = await db.run(
      'INSERT INTO conversations (user_id, chat_type, message) VALUES (?, ?, ?)',
      [ctx.from.id, 'private', userMessage]
    );

    session.conversationId = convResult.id;

    // 分析情感
    const sentiment = await learning.analyzeSentiment(userMessage);

    // 根据对话阶段生成回复
    const flow = await scriptManager.getPrivateConversationFlow(
      ctx.from.id,
      session.step,
      { sentiment, message: userMessage }
    );

    if (flow) {
      // 延迟发送（模拟真实对话）
      setTimeout(async () => {
        const sentMsg = await ctx.reply(flow.message);

        // 更新对话记录
        await db.run(
          'UPDATE conversations SET response = ?, script_type = ? WHERE id = ?',
          [flow.message, flow.type, session.conversationId]
        );

        // 更新会话
        session.step = flow.nextStep;
        session.lastMessage = flow.message;

        logger.debug(`发送话术 [${flow.type}]: 用户 ${ctx.from.id}`);

      }, flow.delay);
    }

    // 评估对话结果（异步）
    setTimeout(async () => {
      await learning.evaluateConversation(session.conversationId);
    }, 60000); // 1分钟后评估
  }

  // 处理群组消息
  async handleGroupMessage(ctx) {
    // 检查是否是@机器人的消息或特定关键词
    const message = ctx.message.text || '';
    const botUsername = ctx.botInfo?.username;

    if (message.includes(`@${botUsername}`) || message.includes('/bot')) {
      const script = await scriptManager.getGroupScript('engagement');
      await ctx.reply(script);
    }
  }

  // 处理启动命令
  async handleStart(ctx) {
    // 保存用户信息
    await db.run(
      `INSERT OR REPLACE INTO users
       (telegram_id, username, first_name, last_name, source)
       VALUES (?, ?, ?, ?, ?)`,
      [
        ctx.from.id,
        ctx.from.username,
        ctx.from.first_name,
        ctx.from.last_name,
        ctx.payload || 'direct'
      ]
    );

    // 发送欢迎消息
    const welcomeScript = await scriptManager.getScript('greeting', 'private');

    await ctx.reply(welcomeScript, Markup.keyboard([
      ['📱 获取优惠', '💰 了解项目'],
      ['📊 查看统计', '🆘 联系客服']
    ]).resize());

    logger.info(`新用户启动: ${ctx.from.id} (${ctx.from.username || 'no_username'})`);
  }

  // 检查是否是管理员
  isAdmin(userId) {
    return userId.toString() === config.bot.adminChatId;
  }

  // 启动 Bot
  async start() {
    // 连接数据库
    await db.connect();

    // 启动 Bot
    if (config.bot.webhook) {
      await this.bot.launch({ webhook: { domain: config.bot.webhook, port: 3000 } });
    } else {
      await this.bot.launch();
    }

    logger.info('🤖 Bot 已启动');

    // 优雅关闭
    process.once('SIGINT', () => this.stop());
    process.once('SIGTERM', () => this.stop());
  }

  // 停止 Bot
  async stop() {
    this.bot.stop('SIGTERM');
    await db.close();
    logger.info('Bot 已停止');
  }
}

module.exports = MarketingBot;
