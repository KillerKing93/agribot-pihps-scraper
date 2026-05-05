const { scrapeDate } = require('./src/scraper');

async function testScraper() {
    const dates = [
        new Date().toISOString().slice(0, 10),
        new Date(new Date().setFullYear(new Date().getFullYear() - 1)).toISOString().slice(0, 10),
        new Date(new Date().setFullYear(new Date().getFullYear() - 2)).toISOString().slice(0, 10),
        new Date(new Date().setFullYear(new Date().getFullYear() - 3)).toISOString().slice(0, 10)
    ];

    console.log("Testing scraper with 4 specific dates spanning 3 years...");
    
    for (const date of dates) {
        try {
            await scrapeDate(date);
        } catch (err) {
            console.error(`Failed to scrape ${date}:`, err.message);
        }
    }
    
    console.log("\nFinished testing scraper. Run check_db.js to see results.");
}

testScraper();
