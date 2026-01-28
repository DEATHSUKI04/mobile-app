// Atomic Wallet Mobile - Prank Version
// =====================================

const COINGECKO_API = 'https://api.coingecko.com/api/v3';
const UPDATE_INTERVAL = 30000;

const ASSETS_CONFIG = {
    btc: {
        name: 'Bitcoin', symbol: 'BTC', coingeckoId: 'bitcoin',
        logo: 'https://assets.coingecko.com/coins/images/1/small/bitcoin.png',
        color: '#F7931A', decimals: 8
    },
    eth: {
        name: 'Ethereum', symbol: 'ETH', coingeckoId: 'ethereum',
        logo: 'https://assets.coingecko.com/coins/images/279/small/ethereum.png',
        color: '#627EEA', decimals: 8
    },
    xmr: {
        name: 'Monero', symbol: 'XMR', coingeckoId: 'monero',
        logo: 'https://assets.coingecko.com/coins/images/69/small/monero_logo.png',
        color: '#FF6600', decimals: 6
    },
    sol: {
        name: 'Solana', symbol: 'SOL', coingeckoId: 'solana',
        logo: 'https://assets.coingecko.com/coins/images/4128/small/solana.png',
        color: '#9945FF', decimals: 6
    },
    ada: {
        name: 'Cardano', symbol: 'ADA', coingeckoId: 'cardano',
        logo: 'https://assets.coingecko.com/coins/images/975/small/cardano.png',
        color: '#0033AD', decimals: 6
    },
    dot: {
        name: 'Polkadot', symbol: 'DOT', coingeckoId: 'polkadot',
        logo: 'https://assets.coingecko.com/coins/images/12171/small/polkadot.png',
        color: '#E6007A', decimals: 6
    },
    doge: {
        name: 'Dogecoin', symbol: 'DOGE', coingeckoId: 'dogecoin',
        logo: 'https://assets.coingecko.com/coins/images/5/small/dogecoin.png',
        color: '#C2A633', decimals: 4
    },
    ltc: {
        name: 'Litecoin', symbol: 'LTC', coingeckoId: 'litecoin',
        logo: 'https://assets.coingecko.com/coins/images/2/small/litecoin.png',
        color: '#BFBBBB', decimals: 8
    },
    xrp: {
        name: 'XRP', symbol: 'XRP', coingeckoId: 'ripple',
        logo: 'https://assets.coingecko.com/coins/images/44/small/xrp-symbol-white-128.png',
        color: '#23292F', decimals: 6
    },
    bnb: {
        name: 'BNB', symbol: 'BNB', coingeckoId: 'binancecoin',
        logo: 'https://assets.coingecko.com/coins/images/825/small/bnb-icon2_2x.png',
        color: '#F3BA2F', decimals: 6
    },
    avax: {
        name: 'Avalanche', symbol: 'AVAX', coingeckoId: 'avalanche-2',
        logo: 'https://assets.coingecko.com/coins/images/12559/small/Avalanche_Circle_RedWhite_Trans.png',
        color: '#E84142', decimals: 6
    },
    matic: {
        name: 'Polygon', symbol: 'MATIC', coingeckoId: 'matic-network',
        logo: 'https://assets.coingecko.com/coins/images/4713/small/polygon.png',
        color: '#8247E5', decimals: 6
    }
};

const ADDRESSES = {
    btc: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
    eth: '0x742d35Cc6634C0532925a3b844Bc9e7595f8dE21',
    xmr: '4A8fK9pL2mNqR5sT7vWxY3zA6bC8dE0fG1hI2jK3lM4nO5pQ6rS7tU8vW9xY0zA1bC2dE3fG4hI5jK6lM7nO8pQ9rS0',
    sol: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
    ada: 'addr1qxckhllh7d5xmp4lvgth8vfzgy4wqzgz8wvdgp0mxf8p4jm5',
    dot: '15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5',
    doge: 'DRSqEwcnJX3GZWH9Twtwk8D5ewqdJzi13k',
    ltc: 'ltc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
    xrp: 'rN7n3473SaZBCG4dFL83w7a1RXtXtbk2D9',
    bnb: 'bnb1grpf0955h0ykzq3ar5nmum7y6gdfl6lxfn46h2',
    avax: '0x742d35Cc6634C0532925a3b844Bc9e7595f8dE21',
    matic: '0x742d35Cc6634C0532925a3b844Bc9e7595f8dE21'
};

const SEED_WORDS = [
    'abandon', 'ability', 'able', 'about', 'above', 'absent',
    'absorb', 'abstract', 'absurd', 'abuse', 'access', 'accident'
];

let balances = {};
let prices = {};
let chartData = {};
let transactions = [];
let currentPage = 'wallet';
let currentAsset = null;

Object.keys(ASSETS_CONFIG).forEach(asset => {
    balances[asset] = 0;
    prices[asset] = { eur: 0, change: 0, high24h: 0, low24h: 0, marketCap: 0, volume: 0 };
});

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    loadSavedData();
    setupNavigation();
    setupEventListeners();
    renderAssetsList();
    populateSelects();
    fetchPrices();
    generateQRCode();
    renderAll();
    setupFullscreen();

    setInterval(fetchPrices, UPDATE_INTERVAL);
});

function loadSavedData() {
    const saved = localStorage.getItem('atomicWalletMobile');
    if (saved) {
        const data = JSON.parse(saved);
        balances = { ...balances, ...data.balances };
        transactions = data.transactions || [];
    }
}

function saveData() {
    localStorage.setItem('atomicWalletMobile', JSON.stringify({ balances, transactions }));
}

// Render Assets List
function renderAssetsList() {
    const container = document.getElementById('assetsList');
    if (!container) return;

    container.innerHTML = Object.entries(ASSETS_CONFIG).map(([key, asset]) => `
        <div class="asset-item" data-asset="${key}">
            <div class="asset-icon" style="background:${asset.color}">
                <img src="${asset.logo}" alt="${asset.symbol}">
                <span class="asset-icon-fallback">${asset.symbol.charAt(0)}</span>
            </div>
            <div class="asset-info">
                <span class="asset-name">${asset.name}</span>
                <span class="asset-symbol">${asset.symbol}</span>
            </div>
            <div class="asset-price">
                <span class="price" id="${key}Price">€0.00</span>
                <span class="price-change positive" id="${key}Change">+0.00%</span>
            </div>
            <div class="asset-balance">
                <span class="balance-crypto" id="${key}Balance">0.${'0'.repeat(asset.decimals)}</span>
                <span class="balance-fiat" id="${key}BalanceFiat">€0.00</span>
            </div>
        </div>
    `).join('');

    container.querySelectorAll('.asset-item').forEach(item => {
        item.addEventListener('click', () => openAssetDetail(item.dataset.asset));
    });
}

function populateSelects() {
    ['exchangeFrom', 'exchangeTo', 'buyCrypto', 'sellCrypto'].forEach(selectId => {
        const select = document.getElementById(selectId);
        if (!select) return;
        select.innerHTML = Object.entries(ASSETS_CONFIG).map(([key, asset]) =>
            `<option value="${key}">${asset.symbol}</option>`
        ).join('');
    });
}

// Navigation
function setupNavigation() {
    // Tab bar
    document.querySelectorAll('.tab-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const page = item.dataset.page;
            if (page) navigateToPage(page);
        });
    });

    // Quick action buttons with data-page
    document.querySelectorAll('[data-page]').forEach(item => {
        if (!item.classList.contains('tab-item')) {
            item.addEventListener('click', () => {
                const page = item.dataset.page;
                if (page) navigateToPage(page);
            });
        }
    });

    // Back buttons
    document.getElementById('backToWallet')?.addEventListener('click', () => navigateToPage('wallet'));
    document.getElementById('backFromSettings')?.addEventListener('click', () => navigateToPage('wallet'));

    // Settings header button
    document.getElementById('settingsHeaderBtn')?.addEventListener('click', () => navigateToPage('settings'));
}

function navigateToPage(page) {
    currentPage = page;

    document.querySelectorAll('.tab-item').forEach(nav => {
        nav.classList.toggle('active', nav.dataset.page === page);
    });

    document.querySelectorAll('.page').forEach(p => {
        p.classList.toggle('active', p.id === `page-${page}`);
    });

    // Scroll to top
    document.querySelector('.pages-container')?.scrollTo(0, 0);
}

// Open Asset Detail
function openAssetDetail(assetKey) {
    currentAsset = assetKey;
    const asset = ASSETS_CONFIG[assetKey];

    document.getElementById('detailAssetIcon').innerHTML =
        `<div class="detail-icon-wrap" style="background:${asset.color}">
            <img src="${asset.logo}" alt="${asset.symbol}">
            <span class="asset-icon-fallback">${asset.symbol.charAt(0)}</span>
        </div>`;

    document.getElementById('detailHeaderTitle').textContent = asset.name;
    document.getElementById('detailAssetSymbol').textContent = asset.symbol;

    updateAssetDetailPrices();

    const balance = balances[assetKey];
    document.getElementById('detailBalanceCrypto').textContent =
        `${balance.toFixed(asset.decimals)} ${asset.symbol}`;
    document.getElementById('detailBalanceFiat').textContent =
        `€${formatEur(balance * prices[assetKey].eur)}`;

    fetchChartData(assetKey, 7);
    renderAssetTransactions(assetKey);

    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById('page-asset-detail').classList.add('active');
    document.querySelectorAll('.tab-item').forEach(nav => nav.classList.remove('active'));

    document.querySelector('.pages-container')?.scrollTo(0, 0);
}

function updateAssetDetailPrices() {
    if (!currentAsset) return;

    const price = prices[currentAsset];
    document.getElementById('detailPrice').textContent = `€${formatNumber(price.eur)}`;

    const changeEl = document.getElementById('detailChange');
    changeEl.textContent = `${price.change >= 0 ? '+' : ''}${price.change.toFixed(2)}%`;
    changeEl.className = `detail-change ${price.change >= 0 ? 'positive' : 'negative'}`;

    document.getElementById('stat24hHigh').textContent = `€${formatNumber(price.high24h)}`;
    document.getElementById('stat24hLow').textContent = `€${formatNumber(price.low24h)}`;
    document.getElementById('statMarketCap').textContent = formatLargeNumber(price.marketCap);
    document.getElementById('statVolume').textContent = formatLargeNumber(price.volume);
}

// Chart
async function fetchChartData(assetKey, days) {
    const asset = ASSETS_CONFIG[assetKey];
    try {
        const response = await fetch(
            `${COINGECKO_API}/coins/${asset.coingeckoId}/market_chart?vs_currency=eur&days=${days}`
        );
        const data = await response.json();
        if (data.prices) {
            chartData[assetKey] = data.prices;
            renderChart(assetKey, data.prices);
        }
    } catch (error) {
        const fakeData = generateFakeChartData(days, prices[assetKey].eur);
        chartData[assetKey] = fakeData;
        renderChart(assetKey, fakeData);
    }
}

function generateFakeChartData(days, currentPrice) {
    const data = [];
    const now = Date.now();
    const interval = (days * 24 * 60 * 60 * 1000) / 100;
    let price = currentPrice * (0.9 + Math.random() * 0.2);

    for (let i = 100; i >= 0; i--) {
        const time = now - (i * interval);
        price = price * (0.98 + Math.random() * 0.04);
        data.push([time, price]);
    }
    data[data.length - 1][1] = currentPrice;
    return data;
}

function renderChart(assetKey, data) {
    const canvas = document.getElementById('priceChart');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 2;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;
    const padding = { top: 10, right: 10, bottom: 28, left: 50 };

    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    const priceValues = data.map(d => d[1]);
    const minPrice = Math.min(...priceValues);
    const maxPrice = Math.max(...priceValues);
    const priceRange = maxPrice - minPrice || 1;

    ctx.clearRect(0, 0, width, height);

    // Grid
    ctx.strokeStyle = '#2d3561';
    ctx.lineWidth = 0.5;

    for (let i = 0; i <= 4; i++) {
        const y = padding.top + (chartHeight / 4) * i;
        ctx.beginPath();
        ctx.moveTo(padding.left, y);
        ctx.lineTo(width - padding.right, y);
        ctx.stroke();

        const price = maxPrice - (priceRange / 4) * i;
        ctx.fillStyle = '#a0a0b0';
        ctx.font = '10px Inter';
        ctx.textAlign = 'right';
        ctx.fillText(`€${formatNumber(price)}`, padding.left - 5, y + 3);
    }

    const startPrice = data[0][1];
    const endPrice = data[data.length - 1][1];
    const isUp = endPrice >= startPrice;

    // Gradient fill
    const gradient = ctx.createLinearGradient(0, padding.top, 0, height - padding.bottom);
    if (isUp) {
        gradient.addColorStop(0, 'rgba(0, 210, 106, 0.3)');
        gradient.addColorStop(1, 'rgba(0, 210, 106, 0)');
    } else {
        gradient.addColorStop(0, 'rgba(255, 71, 87, 0.3)');
        gradient.addColorStop(1, 'rgba(255, 71, 87, 0)');
    }

    // Area
    ctx.beginPath();
    data.forEach((point, i) => {
        const x = padding.left + (i / (data.length - 1)) * chartWidth;
        const y = padding.top + ((maxPrice - point[1]) / priceRange) * chartHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.lineTo(padding.left + chartWidth, height - padding.bottom);
    ctx.lineTo(padding.left, height - padding.bottom);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    // Line
    ctx.beginPath();
    data.forEach((point, i) => {
        const x = padding.left + (i / (data.length - 1)) * chartWidth;
        const y = padding.top + ((maxPrice - point[1]) / priceRange) * chartHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = isUp ? '#00d26a' : '#ff4757';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Time labels
    ctx.fillStyle = '#a0a0b0';
    ctx.font = '10px Inter';
    ctx.textAlign = 'center';

    for (let i = 0; i <= 4; i++) {
        const dataIndex = Math.floor((i / 4) * (data.length - 1));
        const x = padding.left + (i / 4) * chartWidth;
        const date = new Date(data[dataIndex][0]);
        const label = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        ctx.fillText(label, x, height - 8);
    }
}

// Event Listeners
function setupEventListeners() {
    // Portfolio card -> edit modal
    document.getElementById('portfolioCard')?.addEventListener('click', () => openModal('editModal'));

    // Send/Receive
    document.getElementById('sendBtn')?.addEventListener('click', () => openModal('sendModal'));
    document.getElementById('receiveBtn')?.addEventListener('click', () => openModal('receiveModal'));

    // Detail page buttons
    document.getElementById('detailSendBtn')?.addEventListener('click', () => openModal('sendModal'));
    document.getElementById('detailReceiveBtn')?.addEventListener('click', () => openModal('receiveModal'));
    document.getElementById('detailBuyBtn')?.addEventListener('click', () => navigateToPage('buy'));
    document.getElementById('detailExchangeBtn')?.addEventListener('click', () => navigateToPage('exchange'));

    // Timeframe buttons
    document.querySelectorAll('.timeframe-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.timeframe-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            if (currentAsset) fetchChartData(currentAsset, parseInt(btn.dataset.period));
        });
    });

    setupSendModal();
    setupReceiveModal();
    setupEditModal();
    setupSeedModal();
    setupExchange();
    setupBuy();
    setupSell();
    setupSettings();

    // Asset search
    document.getElementById('assetSearch')?.addEventListener('input', filterAssets);
}

// Send Modal
function setupSendModal() {
    document.getElementById('closeSendModal')?.addEventListener('click', () => closeModal('sendModal'));
    document.getElementById('cancelSendBtn')?.addEventListener('click', () => closeModal('sendModal'));

    document.getElementById('sendMaxBtn')?.addEventListener('click', () => {
        const asset = currentAsset || 'btc';
        const input = document.getElementById('sendAmount');
        if (input) {
            input.value = balances[asset].toFixed(ASSETS_CONFIG[asset].decimals);
            updateSendFiat();
        }
    });

    document.getElementById('sendAmount')?.addEventListener('input', updateSendFiat);

    document.getElementById('confirmSendBtn')?.addEventListener('click', () => {
        const address = document.getElementById('sendAddress').value;
        const amount = parseFloat(document.getElementById('sendAmount').value);
        const asset = currentAsset || 'btc';

        if (!address || address.length < 10) { showToast('Enter a valid address'); return; }
        if (!amount || amount <= 0 || amount > balances[asset]) { showToast('Invalid amount'); return; }

        const fee = amount * 0.0001;
        balances[asset] -= (amount + fee);

        transactions.unshift({
            id: 'tx' + Date.now(), type: 'sent', asset, amount,
            address: address.substring(0, 12) + '...', time: Date.now(), fee
        });

        saveData();
        renderAll();
        closeModal('sendModal');
        showToast('Sent!');
        document.getElementById('sendAddress').value = '';
        document.getElementById('sendAmount').value = '';
    });

    document.getElementById('sendModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'sendModal') closeModal('sendModal');
    });
}

function updateSendFiat() {
    const amount = parseFloat(document.getElementById('sendAmount')?.value) || 0;
    const asset = currentAsset || 'btc';
    const fiat = document.getElementById('sendAmountFiat');
    if (fiat) fiat.textContent = formatEur(amount * prices[asset].eur);
}

// Receive Modal
function setupReceiveModal() {
    document.getElementById('closeReceiveModal')?.addEventListener('click', () => closeModal('receiveModal'));
    document.getElementById('copyAddressBtn')?.addEventListener('click', () => {
        const asset = currentAsset || 'btc';
        navigator.clipboard.writeText(ADDRESSES[asset] || ADDRESSES.btc);
        showToast('Copied!');
    });
    document.getElementById('receiveModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'receiveModal') closeModal('receiveModal');
    });
}

// Edit Modal
function setupEditModal() {
    document.getElementById('closeEditModal')?.addEventListener('click', () => closeModal('editModal'));

    document.getElementById('applyBalancesBtn')?.addEventListener('click', () => {
        Object.keys(ASSETS_CONFIG).forEach(asset => {
            const input = document.getElementById(`edit${asset.toUpperCase()}Balance`);
            if (input) balances[asset] = parseFloat(input.value) || 0;
        });
        saveData();
        renderAll();
        closeModal('editModal');
    });

    document.getElementById('resetBalancesBtn')?.addEventListener('click', () => {
        Object.keys(balances).forEach(key => balances[key] = 0);
        transactions = [];
        saveData();
        renderAll();
        closeModal('editModal');
    });

    document.querySelectorAll('.preset-btn[data-eur]').forEach(btn => {
        btn.addEventListener('click', () => {
            const eurAmount = parseFloat(btn.dataset.eur);
            const distribution = {
                btc: 0.40, eth: 0.25, xmr: 0.15, sol: 0.10,
                ada: 0.025, dot: 0.025, doge: 0.025, ltc: 0.025
            };
            Object.entries(distribution).forEach(([asset, ratio]) => {
                if (prices[asset].eur > 0) {
                    const value = (eurAmount * ratio) / prices[asset].eur;
                    const input = document.getElementById(`edit${asset.toUpperCase()}Balance`);
                    if (input) input.value = value.toFixed(ASSETS_CONFIG[asset]?.decimals || 6);
                }
            });
        });
    });

    document.getElementById('editModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'editModal') closeModal('editModal');
    });
}

function updateEditModalInputs() {
    const grid = document.getElementById('editBalancesGrid');
    if (!grid) return;

    const existingInputs = grid.querySelectorAll('.form-group');
    if (existingInputs.length < Object.keys(ASSETS_CONFIG).length) {
        grid.innerHTML = Object.entries(ASSETS_CONFIG).map(([key, asset]) => `
            <div class="form-group">
                <label>
                    <img src="${asset.logo}" alt="${asset.symbol}" onerror="this.style.display='none'">
                    ${asset.symbol}
                </label>
                <input type="text" id="edit${key.toUpperCase()}Balance" placeholder="0.00" value="${balances[key].toFixed(asset.decimals)}" inputmode="decimal">
            </div>
        `).join('');
    } else {
        const editModal = document.getElementById('editModal');
        if (editModal && !editModal.classList.contains('active')) {
            Object.entries(ASSETS_CONFIG).forEach(([key, asset]) => {
                const input = document.getElementById(`edit${key.toUpperCase()}Balance`);
                if (input) input.value = balances[key].toFixed(asset.decimals);
            });
        }
    }
}

// Seed Modal
function setupSeedModal() {
    document.getElementById('backupBtn')?.addEventListener('click', () => {
        renderSeedWords();
        openModal('seedModal');
    });
    document.getElementById('closeSeedModal')?.addEventListener('click', () => closeModal('seedModal'));
    document.getElementById('copySeedBtn')?.addEventListener('click', () => {
        navigator.clipboard.writeText(SEED_WORDS.join(' '));
        showToast('Copied!');
    });
    document.getElementById('seedModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'seedModal') closeModal('seedModal');
    });
}

function renderSeedWords() {
    const grid = document.getElementById('seedGrid');
    if (!grid) return;
    grid.innerHTML = SEED_WORDS.map((word, i) => `
        <div class="seed-word"><span class="num">${i + 1}</span>${word}</div>
    `).join('');
}

// Exchange
function setupExchange() {
    const fromAmount = document.getElementById('exchangeFromAmount');
    const fromSelect = document.getElementById('exchangeFrom');
    const toSelect = document.getElementById('exchangeTo');

    const updateExchange = () => {
        const from = fromSelect?.value;
        const amount = parseFloat(fromAmount?.value) || 0;
        const to = toSelect?.value;

        if (from && to && prices[from] && prices[to]) {
            const rate = prices[from].eur / prices[to].eur;
            const result = amount * rate * 0.99;
            document.getElementById('exchangeToAmount').value = result.toFixed(8);
            document.getElementById('exchangeRate').textContent = `1 ${from.toUpperCase()} = ${rate.toFixed(6)} ${to.toUpperCase()}`;
        }
        document.getElementById('exchangeFromBalance').textContent = (balances[from] || 0).toFixed(6);
    };

    fromAmount?.addEventListener('input', updateExchange);
    fromSelect?.addEventListener('change', updateExchange);
    toSelect?.addEventListener('change', updateExchange);

    document.getElementById('swapBtn')?.addEventListener('click', () => {
        const fromVal = fromSelect.value;
        fromSelect.value = toSelect.value;
        toSelect.value = fromVal;
        updateExchange();
    });

    document.getElementById('exchangeBtn')?.addEventListener('click', () => {
        const from = fromSelect?.value;
        const to = toSelect?.value;
        const amount = parseFloat(fromAmount?.value) || 0;

        if (amount <= 0 || amount > balances[from]) { showToast('Invalid amount'); return; }

        const rate = prices[from].eur / prices[to].eur;
        const result = amount * rate * 0.99;

        balances[from] -= amount;
        balances[to] += result;

        transactions.unshift({
            id: 'tx' + Date.now(), type: 'exchange',
            fromAsset: from, toAsset: to, fromAmount: amount, toAmount: result, time: Date.now()
        });

        saveData();
        renderAll();
        showToast('Exchanged!');
        fromAmount.value = '';
        updateExchange();
    });
}

// Buy
function setupBuy() {
    const buyAmount = document.getElementById('buyAmount');
    const buyCrypto = document.getElementById('buyCrypto');
    const buyBtn = document.getElementById('buyBtn');

    const updateBuy = () => {
        const amount = parseFloat(buyAmount?.value) || 0;
        const crypto = buyCrypto?.value;
        if (crypto && prices[crypto]) {
            document.getElementById('buyReceiveAmount').value = (amount / prices[crypto].eur).toFixed(8);
        }
        if (buyBtn && crypto) buyBtn.textContent = `Buy ${crypto.toUpperCase()}`;
    };

    buyAmount?.addEventListener('input', updateBuy);
    buyCrypto?.addEventListener('change', updateBuy);

    buyBtn?.addEventListener('click', () => {
        const amount = parseFloat(buyAmount?.value) || 0;
        const crypto = buyCrypto?.value;
        if (amount < 10) { showToast('Min €10'); return; }

        const result = amount / prices[crypto].eur;
        balances[crypto] += result;

        transactions.unshift({
            id: 'tx' + Date.now(), type: 'received', asset: crypto,
            amount: result, address: 'Card Purchase', time: Date.now()
        });

        saveData();
        renderAll();
        showToast(`Bought ${result.toFixed(6)} ${crypto.toUpperCase()}`);
        buyAmount.value = '';
        updateBuy();
    });

    document.querySelectorAll('.method-option').forEach(opt => {
        opt.addEventListener('click', () => {
            document.querySelectorAll('.method-option').forEach(o => o.classList.remove('active'));
            opt.classList.add('active');
        });
    });
}

// Sell
function setupSell() {
    const sellAmount = document.getElementById('sellAmount');
    const sellCrypto = document.getElementById('sellCrypto');

    const updateSell = () => {
        const amount = parseFloat(sellAmount?.value) || 0;
        const crypto = sellCrypto?.value;
        if (crypto && prices[crypto]) {
            const result = amount * prices[crypto].eur * 0.98;
            document.getElementById('sellReceiveAmount').value = result.toFixed(2);
            document.getElementById('sellEstimate').textContent = `€${result.toFixed(2)}`;
        }
        document.getElementById('sellCryptoBalance').textContent =
            (balances[crypto] || 0).toFixed(ASSETS_CONFIG[crypto]?.decimals || 6);
    };

    sellAmount?.addEventListener('input', updateSell);
    sellCrypto?.addEventListener('change', updateSell);

    document.getElementById('sellBtn')?.addEventListener('click', () => {
        const amount = parseFloat(sellAmount?.value) || 0;
        const crypto = sellCrypto?.value;
        if (amount <= 0 || amount > balances[crypto]) { showToast('Invalid amount'); return; }

        balances[crypto] -= amount;
        const eurReceived = amount * prices[crypto].eur * 0.98;

        transactions.unshift({
            id: 'tx' + Date.now(), type: 'sold', asset: crypto,
            amount, eurAmount: eurReceived, time: Date.now()
        });

        saveData();
        renderAll();
        showToast(`Sold for €${eurReceived.toFixed(2)}`);
        sellAmount.value = '';
        updateSell();
    });
}

// Fullscreen
function setupFullscreen() {
    const btn = document.getElementById('fullscreenBtn');
    const status = document.getElementById('fullscreenStatus');
    if (!btn) return;

    // Update status text
    function updateStatus() {
        const isFS = !!(document.fullscreenElement || document.webkitFullscreenElement);
        if (status) status.textContent = isFS ? 'On' : 'Off';
    }

    btn.addEventListener('click', () => {
        const isFS = !!(document.fullscreenElement || document.webkitFullscreenElement);

        if (!isFS) {
            const el = document.documentElement;
            if (el.requestFullscreen) {
                el.requestFullscreen();
            } else if (el.webkitRequestFullscreen) {
                el.webkitRequestFullscreen();
            }
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen();
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            }
        }
    });

    document.addEventListener('fullscreenchange', updateStatus);
    document.addEventListener('webkitfullscreenchange', updateStatus);
    updateStatus();
}

// Settings
function setupSettings() {
    document.getElementById('resetWalletBtn')?.addEventListener('click', () => {
        if (confirm('Reset wallet?')) {
            localStorage.removeItem('atomicWalletMobile');
            location.reload();
        }
    });
}

// Filter Assets
function filterAssets() {
    const search = document.getElementById('assetSearch')?.value.toLowerCase() || '';
    document.querySelectorAll('.asset-item').forEach(item => {
        const name = item.querySelector('.asset-name')?.textContent.toLowerCase() || '';
        const symbol = item.querySelector('.asset-symbol')?.textContent.toLowerCase() || '';
        item.style.display = (name.includes(search) || symbol.includes(search)) ? '' : 'none';
    });
}

// Fetch Prices
async function fetchPrices() {
    try {
        const ids = Object.values(ASSETS_CONFIG).map(a => a.coingeckoId).join(',');
        const response = await fetch(
            `${COINGECKO_API}/coins/markets?vs_currency=eur&ids=${ids}&price_change_percentage=24h`
        );
        const data = await response.json();

        data.forEach(coin => {
            const assetKey = Object.keys(ASSETS_CONFIG).find(
                key => ASSETS_CONFIG[key].coingeckoId === coin.id
            );
            if (assetKey) {
                prices[assetKey] = {
                    eur: coin.current_price || 0,
                    change: coin.price_change_percentage_24h || 0,
                    high24h: coin.high_24h || 0,
                    low24h: coin.low_24h || 0,
                    marketCap: coin.market_cap || 0,
                    volume: coin.total_volume || 0
                };
            }
        });

        renderAll();
        if (currentAsset) updateAssetDetailPrices();
    } catch (error) {
        console.log('Could not fetch prices');
    }
}

// QR Code
function generateQRCode() {
    const container = document.getElementById('receiveQr');
    if (!container) return;

    const size = 156;
    const modules = 25;
    const moduleSize = size / modules;

    let svg = `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">`;
    svg += `<rect width="${size}" height="${size}" fill="white"/>`;

    const hash = (ADDRESSES.btc || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0);

    for (let y = 0; y < modules; y++) {
        for (let x = 0; x < modules; x++) {
            if ((x < 7 && y < 7) || (x >= modules - 7 && y < 7) || (x < 7 && y >= modules - 7)) {
                const isOuter = x === 0 || x === 6 || y === 0 || y === 6 ||
                               x === modules - 1 || x === modules - 7 || y === modules - 1 || y === modules - 7;
                const isInner = (x >= 2 && x <= 4 && y >= 2 && y <= 4) ||
                               (x >= modules - 5 && x <= modules - 3 && y >= 2 && y <= 4) ||
                               (x >= 2 && x <= 4 && y >= modules - 5 && y <= modules - 3);
                if (isOuter || isInner) {
                    svg += `<rect x="${x * moduleSize}" y="${y * moduleSize}" width="${moduleSize}" height="${moduleSize}" fill="black"/>`;
                }
            } else {
                const rand = Math.sin(hash * (x + 1) * (y + 1)) * 10000;
                if (rand - Math.floor(rand) > 0.5) {
                    svg += `<rect x="${x * moduleSize}" y="${y * moduleSize}" width="${moduleSize}" height="${moduleSize}" fill="black"/>`;
                }
            }
        }
    }

    svg += '</svg>';
    container.innerHTML = svg;
}

// Render All
function renderAll() {
    renderPrices();
    renderBalances();
    renderPortfolioTotal();
    renderHistory();
    updateEditModalInputs();
}

function renderPrices() {
    Object.keys(ASSETS_CONFIG).forEach(asset => {
        const priceEl = document.getElementById(`${asset}Price`);
        const changeEl = document.getElementById(`${asset}Change`);
        if (priceEl) priceEl.textContent = `€${formatNumber(prices[asset].eur)}`;
        if (changeEl) {
            const change = prices[asset].change;
            changeEl.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
            changeEl.className = `price-change ${change >= 0 ? 'positive' : 'negative'}`;
        }
    });
}

function renderBalances() {
    Object.keys(ASSETS_CONFIG).forEach(asset => {
        const config = ASSETS_CONFIG[asset];
        const balanceEl = document.getElementById(`${asset}Balance`);
        const fiatEl = document.getElementById(`${asset}BalanceFiat`);
        if (balanceEl) balanceEl.textContent = balances[asset].toFixed(config.decimals);
        if (fiatEl) fiatEl.textContent = `€${formatEur(balances[asset] * prices[asset].eur)}`;
    });

    if (currentAsset) {
        const asset = ASSETS_CONFIG[currentAsset];
        const balance = balances[currentAsset];
        const cryptoEl = document.getElementById('detailBalanceCrypto');
        const fiatEl = document.getElementById('detailBalanceFiat');
        if (cryptoEl) cryptoEl.textContent = `${balance.toFixed(asset.decimals)} ${asset.symbol}`;
        if (fiatEl) fiatEl.textContent = `€${formatEur(balance * prices[currentAsset].eur)}`;
    }
}

function renderPortfolioTotal() {
    let total = 0;
    let weightedChange = 0;

    Object.keys(ASSETS_CONFIG).forEach(asset => {
        const value = balances[asset] * prices[asset].eur;
        total += value;
        weightedChange += value * prices[asset].change;
    });

    const totalEl = document.getElementById('totalBalanceEur');
    if (totalEl) totalEl.textContent = formatEur(total);

    const avgChange = total > 0 ? weightedChange / total : 0;
    const changeEl = document.getElementById('balanceChange');
    if (changeEl) {
        const changeSpan = changeEl.querySelector('span');
        if (changeSpan) changeSpan.textContent = `${avgChange >= 0 ? '+' : ''}${avgChange.toFixed(2)}%`;
        changeEl.className = `portfolio-change ${avgChange >= 0 ? 'positive' : 'negative'}`;
    }
}

function renderHistory() {
    const container = document.getElementById('historyList');
    if (!container) return;

    const filter = document.getElementById('historyFilter')?.value || 'all';
    let filtered = transactions;

    if (filter === 'sent') filtered = transactions.filter(tx => tx.type === 'sent');
    else if (filter === 'received') filtered = transactions.filter(tx => tx.type === 'received');
    else if (filter === 'sold') filtered = transactions.filter(tx => tx.type === 'sold');
    else if (filter === 'exchange') filtered = transactions.filter(tx => tx.type === 'exchange');

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 3c-4.97 0-9 4.03-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9z"/></svg>
                <span>No transactions yet</span>
            </div>`;
        return;
    }

    container.innerHTML = filtered.map(tx => renderTransactionItem(tx)).join('');
}

function renderAssetTransactions(assetKey) {
    const container = document.getElementById('assetTxList');
    if (!container) return;

    const filtered = transactions.filter(tx =>
        tx.asset === assetKey || tx.fromAsset === assetKey || tx.toAsset === assetKey
    );

    if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state"><span>No transactions yet</span></div>`;
        return;
    }

    container.innerHTML = filtered.slice(0, 10).map(tx => renderTransactionItem(tx)).join('');
}

function renderTransactionItem(tx) {
    const date = new Date(tx.time);
    const dateStr = date.toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });

    if (tx.type === 'exchange') {
        return `
            <div class="history-item">
                <div class="history-left">
                    <div class="history-icon received">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.99 11L3 15l3.99 4v-3H14v-2H6.99v-3zM21 9l-3.99-4v3H10v2h7.01v3L21 9z"/></svg>
                    </div>
                    <div class="history-info">
                        <span class="history-type">Exchange</span>
                        <span class="history-date">${dateStr}</span>
                    </div>
                </div>
                <div class="history-right">
                    <span class="history-amount">-${tx.fromAmount.toFixed(6)} ${tx.fromAsset.toUpperCase()}</span>
                    <span class="history-fiat">+${tx.toAmount.toFixed(6)} ${tx.toAsset.toUpperCase()}</span>
                </div>
            </div>`;
    }

    if (tx.type === 'sold') {
        return `
            <div class="history-item">
                <div class="history-left">
                    <div class="history-icon sent">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z"/></svg>
                    </div>
                    <div class="history-info">
                        <span class="history-type">Sold</span>
                        <span class="history-date">${dateStr}</span>
                    </div>
                </div>
                <div class="history-right">
                    <span class="history-amount negative">-${tx.amount.toFixed(6)} ${tx.asset.toUpperCase()}</span>
                    <span class="history-fiat">+€${tx.eurAmount.toFixed(2)}</span>
                </div>
            </div>`;
    }

    const isReceived = tx.type === 'received';
    const asset = ASSETS_CONFIG[tx.asset];

    return `
        <div class="history-item">
            <div class="history-left">
                <div class="history-icon ${isReceived ? 'received' : 'sent'}">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                        ${isReceived
                            ? '<path d="M20 5.41L18.59 4 7 15.59V9H5v10h10v-2H8.41z"/>'
                            : '<path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>'}
                    </svg>
                </div>
                <div class="history-info">
                    <span class="history-type">${isReceived ? 'Received' : 'Sent'}</span>
                    <span class="history-date">${dateStr}</span>
                </div>
            </div>
            <div class="history-right">
                <span class="history-amount ${isReceived ? 'positive' : 'negative'}">
                    ${isReceived ? '+' : '-'}${tx.amount.toFixed(asset?.decimals || 6)} ${tx.asset.toUpperCase()}
                </span>
                <span class="history-fiat">€${formatEur(tx.amount * (prices[tx.asset]?.eur || 0))}</span>
            </div>
        </div>`;
}

document.getElementById('historyFilter')?.addEventListener('change', renderHistory);

// Utilities
function formatEur(amount) {
    return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatNumber(num) {
    if (num >= 1000) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return num.toFixed(2);
}

function formatLargeNumber(num) {
    if (num >= 1e12) return `€${(num / 1e12).toFixed(2)}T`;
    if (num >= 1e9) return `€${(num / 1e9).toFixed(2)}B`;
    if (num >= 1e6) return `€${(num / 1e6).toFixed(2)}M`;
    if (num >= 1e3) return `€${(num / 1e3).toFixed(2)}K`;
    return `€${num.toFixed(2)}`;
}

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('active');
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove('active');
}

function showToast(message) {
    let toast = document.getElementById('toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = '1';
    setTimeout(() => { toast.style.opacity = '0'; }, 2500);
}

// Console API
window.atomicWallet = {
    setBalance: (asset, amount) => {
        if (balances.hasOwnProperty(asset)) {
            balances[asset] = amount;
            saveData();
            renderAll();
        }
    },
    setBalanceEur: (asset, eurAmount) => {
        if (balances.hasOwnProperty(asset) && prices[asset].eur > 0) {
            balances[asset] = eurAmount / prices[asset].eur;
            saveData();
            renderAll();
        }
    },
    addTransaction: (tx) => {
        transactions.unshift({
            id: 'tx' + Date.now(), type: tx.type || 'received',
            asset: tx.asset || 'btc', amount: tx.amount || 1,
            address: tx.address || 'External', time: tx.time || Date.now()
        });
        if (tx.type === 'received') balances[tx.asset || 'btc'] += tx.amount || 1;
        saveData();
        renderAll();
    },
    getBalances: () => balances,
    getPrices: () => prices,
    getAssets: () => Object.keys(ASSETS_CONFIG),
    reset: () => {
        Object.keys(balances).forEach(key => balances[key] = 0);
        transactions = [];
        localStorage.removeItem('atomicWalletMobile');
        renderAll();
    }
};

console.log('%cAtomic Wallet Mobile (Prank)', 'color: #6c5ce7; font-size: 16px; font-weight: bold;');
