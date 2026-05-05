const db = require('./src/db');

db.all('SELECT MIN(recorded_date) as min_date, MAX(recorded_date) as max_date, COUNT(*) as total_records FROM price_history', [], (err, rows) => {
    if (err) {
        console.error(err);
        process.exit(1);
    }
    console.log('Overall Stats:');
    console.log(JSON.stringify(rows[0], null, 2));
    
    db.all("SELECT SUBSTR(recorded_date, 1, 4) as year, COUNT(*) as count FROM price_history GROUP BY year", [], (err, rows) => {
        if (err) {
            console.error(err);
            process.exit(1);
        }
        console.log('\nRecords per year:');
        console.log(JSON.stringify(rows, null, 2));
        
        // Check if we have 3 years
        const years = rows.map(r => r.year).filter(y => y !== null);
        console.log(`\nFound data for years: ${years.join(', ')}`);
        if (years.length >= 3) {
            console.log('Verification SUCCESS: At least 3 years of data found.');
        } else {
            console.log('Verification FAILURE: Less than 3 years of data found.');
        }
        process.exit(0);
    });
});
