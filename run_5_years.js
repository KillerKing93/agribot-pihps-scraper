const { scrapeRange } = require('./src/scraper');

// Start from 5 years ago
const endDate = new Date();
const startDate = new Date();
startDate.setFullYear(startDate.getFullYear() - 5);

console.log(`Starting 5-year data scrape from ${startDate.toISOString().slice(0,10)} to ${endDate.toISOString().slice(0,10)}`);

scrapeRange(startDate.toISOString().slice(0,10), endDate.toISOString().slice(0,10))
    .then(() => {
        console.log("Scraping finished!");
    })
    .catch(err => {
        console.error("Error during scraping:", err);
    });
