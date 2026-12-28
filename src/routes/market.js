const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { getMarketSnapshot, getEventsSnapshot } = require('../services/market');

const router = express.Router();

router.get('/events', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json(await getEventsSnapshot());
  } catch (error) {
    console.error('Erro em /api/events:', error.message);
    res.status(503).json({ error: 'Calendário econômico temporariamente indisponível.', source: 'biquote' });
  }
});

router.get('/quotes', requireAuth, async (req, res) => {
  try {
    const snapshot = await getMarketSnapshot();
    res.json(snapshot);
  } catch (error) {
    console.error('Erro em /api/quotes:', error.message);
    res.status(500).json({ error: 'Falha ao consultar mercado.' });
  }
});

router.get('/market', requireAuth, async (req, res) => {
  try {
    const snapshot = await getMarketSnapshot();
    res.json(snapshot);
  } catch (error) {
    console.error('Erro em /api/market:', error.message);
    res.status(500).json({ error: 'Falha ao consultar mercado.' });
  }
});

module.exports = router;
