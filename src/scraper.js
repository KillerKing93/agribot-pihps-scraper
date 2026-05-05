const axios = require('axios');
const db = require('./db');

const BASE_URL = 'https://www.bi.go.id/hargapangan/WebSite';

/**
 * Fetch list of provinces to get their IDs
 */
async function getProvinces() {
    const res = await axios.get(`${BASE_URL}/Home/GetProvinceAll`);
    return res.data?.data || [];
}

/**
 * Fetch regencies for a province
 */
async function getRegencies(provId) {
    const res = await axios.get(`${BASE_URL}/Home/GetRegencyAll?ref_prov_id=${provId}`);
    return res.data?.data || [];
}

/**
 * Scrape data for a given date range. 
 * Note: Scrapes one province at a time to avoid heavy payload limits.
 */
async function scrapeRange(startDate, endDate) {
    console.log(`[PIHPS] Scraping data from ${startDate} to ${endDate}...`);
    const results = [];
    
    // Transform dates to YYYY-MM-DD if needed
    const sD = new Date(startDate);
    const eD = new Date(endDate);
    const sYr = sD.getFullYear(), sMo = String(sD.getMonth() + 1).padStart(2, '0'), sDay = String(sD.getDate()).padStart(2, '0');
    const eYr = eD.getFullYear(), eMo = String(eD.getMonth() + 1).padStart(2, '0'), eDay = String(eD.getDate()).padStart(2, '0');

    try {
        const provinces = await getProvinces();
        // Just take the first 3 provinces to avoid extremely long running time during live RAG queries,
        // or take all if needed. For AgriHub Agent, top 3 is enough for demo.
        const targetProvinces = provinces.filter(p => p.province_id != 0).slice(0, 3); 

        for (const prov of targetProvinces) {
            const regencies = await getRegencies(prov.province_id);
            const regIds = regencies.filter(r => r.regency_id != 0).map(r => r.regency_id).join(',');
            if (!regIds) continue;

            const payload = new URLSearchParams();
            payload.append('price_type_id', '1');
            payload.append('province_id', prov.province_id);
            payload.append('regency_id', regIds);
            payload.append('start_date', `${sYr}-${sMo}-${sDay}`);
            payload.append('end_date', `${eYr}-${eMo}-${eDay}`);
            payload.append('comcat_id', '');
            payload.append('market_id', '');
            payload.append('tipe_laporan', '1');

            console.log(`[PIHPS] Fetching ${prov.province_name} prices...`);
            const response = await axios.get(`${BASE_URL}/TabelHarga/GetGridDataDaerah?${payload.toString()}`);
            const dataGrid = response.data?.data || [];

            let rowsToInsert = [];
            for (const row of dataGrid) {
                const commodityName = row.commodity_name || row.name;
                if (!commodityName) continue;

                for (const key of Object.keys(row)) {
                    if (/^\d{2}[\/\-]\d{2}[\/\-]\d{4}$/.test(key) || /^\d{4}[\/\-]\d{2}[\/\-]\d{2}$/.test(key)) {
                        const dateStr = key.replace(/\//g, '-');
                        let isoDate = '';
                        if (/^\d{4}/.test(dateStr)) {
                            isoDate = dateStr; 
                        } else {
                            const parts = dateStr.split('-');
                            if (parts[2].length === 4) {
                                isoDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
                            } else {
                                isoDate = dateStr;
                            }
                        }

                        let rawPrice = row[key];
                        if (typeof rawPrice === 'string') rawPrice = rawPrice.replace(/[^\d]/g, '');
                        const price = parseInt(rawPrice, 10);

                        if (!isNaN(price) && price > 0) {
                            rowsToInsert.push({ name: commodityName, price, date: isoDate });
                        }
                    }
                }
            }

            if (rowsToInsert.length > 0) {
                db.serialize(() => {
                    db.run("BEGIN TRANSACTION");
                    const stmt = db.prepare(`
                        INSERT INTO price_history (commodity_name, price, recorded_date) 
                        VALUES (?, ?, ?)
                        ON CONFLICT(commodity_name, recorded_date) 
                        DO UPDATE SET price=excluded.price, created_at=CURRENT_TIMESTAMP
                    `);
                    rowsToInsert.forEach(p => stmt.run(p.name, p.price, p.date));
                    stmt.finalize();
                    db.run("COMMIT");
                });
                results.push(...rowsToInsert);
            }
            await new Promise(r => setTimeout(r, 1000));
        }
        
        console.log(`[PIHPS] Scrape completed. Found ${results.length} total price points.`);
        return results;
    } catch (err) {
        console.error("[PIHPS] Error during scraping:", err.message);
        throw err;
    }
}

/**
 * Scrape data for a single date
 */
async function scrapeDate(dateString) {
    const d = dateString || new Date().toISOString().slice(0, 10);
    return scrapeRange(d, d);
}

module.exports = {
    scrapeDate,
    scrapeRange
};
