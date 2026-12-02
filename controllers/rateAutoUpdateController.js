const mongoose = require('mongoose');
const auto = require('../utils/rateAutoUpdate');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const noDatabase = (res) => errorResponse(res, { statusCode: 503, message: 'The database is not connected.' });

// GET /gold-rates/auto-update : the switch and today's attempts
const getAutoUpdate = async (req, res, next) => {
  try {
    if (mongoose.connection.readyState !== 1) return noDatabase(res);
    return successResponse(res, { message: 'Auto-update status', data: await auto.getState() });
  } catch (error) {
    return next(error);
  }
};

// PUT /gold-rates/auto-update { enabled: true | false }
const setAutoUpdate = async (req, res, next) => {
  try {
    if (mongoose.connection.readyState !== 1) return noDatabase(res);
    if (typeof req.body?.enabled !== 'boolean') {
      return errorResponse(res, { statusCode: 400, message: 'Please send enabled as true or false' });
    }
    await auto.setEnabled(req.body.enabled, req.user._id);
    return successResponse(res, { message: `Auto-update is ${req.body.enabled ? 'on' : 'off'}.`, data: await auto.getState() });
  } catch (error) {
    return next(error);
  }
};

// GET /gold-rates/auto-update/fetch : the current FENEGOSIDA rate, to fill in the admin form
const fetchRateNow = async (req, res) => {
  try {
    return successResponse(res, { message: 'FENEGOSIDA rate fetched', data: await auto.fetchNow() });
  } catch (err) {
    console.error('[Rate fetch]', err.message);
    return errorResponse(res, { statusCode: 502, message: 'Could not get the rate from FENEGOSIDA. Please try again in a minute, or enter it by hand.' });
  }
};

// GET /gold-rates/auto-update/tick : for timers. Public on purpose: it takes no input and can
// only start an attempt that is already due.
const tick = async (req, res) => {
  await auto.safeRun();
  return res.status(204).end();
};

// Lets an ordinary website visit start a due attempt. Used on the visit-counting call, which the
// page never waits for.
const runDueRateUpdate = async (req, res, next) => {
  await auto.safeRun();
  next();
};

module.exports = { fetchRateNow, getAutoUpdate, setAutoUpdate, tick, runDueRateUpdate };
