const Joi = require('joi');
const { idParamSchema, numericLimitQueryRule } = require('./common');

const notificationIdParamSchema = idParamSchema('ID notifikasi');

const listNotificationsQuerySchema = Joi.object({
  limit: numericLimitQueryRule(100),
});

module.exports = {
  notificationIdParamSchema,
  listNotificationsQuerySchema,
};
