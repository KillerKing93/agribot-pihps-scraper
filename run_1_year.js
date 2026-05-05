const axios = require('axios');
const db = require('./src/db');

const BASE_URL = 'https://www.bi.go.id/hargapangan/WebSite';

async function scrape1Year() {
    console.log("Starting BI PIHPS Scraper for the last 1 year...");

    // Setup dates (1 year ago to today)
    const endDateObj = new Date();
    const startDateObj = new Date();
    startDateObj.setFullYear(endDateObj.getFullYear() - 1);

    const sYr = startDateObj.getFullYear(), sMo = String(startDateObj.getMonth() + 1).padStart(2, '0'), sDay = String(startDateObj.getDate()).padStart(2, '0');
    const eYr = endDateObj.getFullYear(), eMo = String(endDateObj.getMonth() + 1).padStart(2, '0'), eDay = String(endDateObj.getDate()).padStart(2, '0');

    try {
        console.log("Fetching provinces...");
        const provRes = await axios.get(`${BASE_URL}/Home/GetProvinceAll`);
        const provinces = provRes.data?.data || [];

        for (const prov of provinces) {
            if (prov.province_id == 0) continue;
            
            console.log(`Fetching regencies for province ${prov.province_name}...`);
            const regRes = await axios.get(`${BASE_URL}/Home/GetRegencyAll?ref_prov_id=${prov.province_id}`);
            const regencies = regRes.data?.data || [];
            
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

            console.log(`Fetching prices for ${prov.province_name} for the past year...`);
            const response = await axios.get(`${BASE_URL}/TabelHarga/GetGridDataDaerah?${payload.toString()}`);
            const dataGrid = response.data?.data || [];

            let rowsToInsert = 0;
            db.serialize(() => {
                db.run("BEGIN TRANSACTION");
                const stmt = db.prepare(`
                    INSERT INTO price_history (commodity_name, price, recorded_date) 
                    VALUES (?, ?, ?)
                    ON CONFLICT(commodity_name, recorded_date) 
                    DO UPDATE SET price=excluded.price, created_at=CURRENT_TIMESTAMP
                `);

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
                                stmt.run(commodityName, price, isoDate);
                                rowsToInsert++;
                            }
                        }
                    }
                }
                stmt.finalize();
                db.run("COMMIT");
            });

            console.log(`Processed ${rowsToInsert} records for ${prov.province_name}`);
            
            // Wait to avoid rate limit
            await new Promise(r => setTimeout(r, 1000));
        }

        console.log("1-year historical scraping completed successfully!");
    } catch (err) {
        console.error("Error during scraping:", err.message);
    }
}

scrape1Year();
