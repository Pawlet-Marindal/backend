const Joi = require('joi');
const { monthQueryRule } = require('./common');

const monthFilterQuerySchema = Joi.object({
  month: monthQueryRule,
});

module.exports = {
  monthFilterQuerySchema,
};
