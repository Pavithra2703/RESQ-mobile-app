// db.js
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: 'localhost',
  user: 'root',        // change if needed
  password: 'Pavithra12#',
  database: 'resq'
});

module.exports = pool;
