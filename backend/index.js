const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise'); // Use mysql2/promise for async/await

const app = express();
app.use(cors());
app.use(express.json());

const PORT = 4000;

// Database connection pool
const pool = mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: 'Pavithra12#', // your MySQL password
  database: 'resq',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// Health check
app.get('/', async (req, res) => {
  try {
    const connection = await pool.getConnection();
    await connection.ping();
    connection.release();
    res.json({ message: 'ResQ API running', database: 'Connected to resq' });
  } catch (e) {
    console.error('Health check error:', e);
    res.status(500).json({ error: 'Database connection failed' });
  }
});

// ========== ORDERS ENDPOINT (NEW) ==========
// ========== ORDERS ENDPOINT (FIXED) ==========
app.post('/orders', async (req, res) => {
  try {
    const { username, items, total, address, timestamp } = req.body;
    
    console.log('Order received:', { username, total, itemsCount: items?.length });
    
    // ✅ FIX: Convert ISO timestamp to MySQL DATETIME format
    const mysqlTimestamp = timestamp ? new Date(timestamp).toISOString().slice(0, 19).replace('T', ' ') : null;
    
    const [result] = await pool.execute(
      `INSERT INTO orders (username, items, total_amount, delivery_address, order_status, created_at) 
       VALUES (?, ?, ?, ?, 'placed', ?)`,
      [username, JSON.stringify(items), total, address, mysqlTimestamp]
    );
    
    console.log('✅ Order saved, ID:', result.insertId);
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('❌ Order save error:', error);
    res.status(500).json({ error: 'Failed to save order' });
  }
});

// ========== BUYER ENDPOINTS ==========
app.post('/buyer/login', async (req, res) => {
  const { username, password } = req.body;
  console.log('Buyer login attempt:', username);
  try {
    const [rows] = await pool.query(
      'SELECT * FROM buyers WHERE username = ? AND password = ? AND isApproved = 1',
      [username, password]
    );
    if (rows.length === 0) {
      console.log('Buyer invalid credentials or not approved');
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials or not approved',
      });
    }
    console.log('Buyer login success, id =', rows[0].id);
    res.json({ success: true, buyer: rows[0] });
  } catch (e) {
    console.error('Buyer login error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get buyer address by username
app.get('/buyer/:username', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT address FROM buyers WHERE username = ?', 
      [req.params.username]
    );
    
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Buyer not found' });
    }
    
    res.json({ 
      address: rows[0].address || 'Address not provided'
    });
  } catch (error) {
    console.error('Buyer fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ========== ADMIN ENDPOINTS ==========
app.post('/admin/login', async (req, res) => {
  const { username, password } = req.body;
  console.log('Admin login attempt:', username);
  try {
    const [rows] = await pool.query(
      'SELECT * FROM admins WHERE username = ? AND password = ?',
      [username, password]
    );
    if (rows.length === 0) {
      console.log('Admin invalid credentials');
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
    console.log('Admin login success');
    res.json({ success: true, admin: rows[0] });
  } catch (e) {
    console.error('Admin login error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all pending signup requests from approval_* tables
app.get('/admin/pending-requests', async (req, res) => {
  try {
    const [sellerRows] = await pool.query(
      'SELECT * FROM approval_sellers ORDER BY created_at DESC'
    );
    const [buyerRows] = await pool.query(
      'SELECT * FROM approval_buyers ORDER BY created_at DESC'
    );
    const [volRows] = await pool.query(
      'SELECT * FROM approval_volunteers ORDER BY created_at DESC'
    );

    res.json({
      sellers: sellerRows,
      buyers: buyerRows,
      volunteers: volRows,
    });
  } catch (e) {
    console.error('Fetch pending requests error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Approve or reject a specific request
app.post('/admin/requests/:role/:id/decision', async (req, res) => {
  const { role, id } = req.params;
  const { decision } = req.body; // 'approve' | 'reject'

  if (!['seller', 'buyer', 'volunteer'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }

  const approvalTable =
    role === 'seller' ? 'approval_sellers'
    : role === 'buyer' ? 'approval_buyers'
    : 'approval_volunteers';

  try {
    if (decision === 'approve') {
      const [rows] = await pool.query(
        `SELECT * FROM ${approvalTable} WHERE id = ?`,
        [id]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Request not found' });
      }
      const r = rows[0];

      if (role === 'seller') {
        await pool.query(
          `INSERT INTO sellers (username, password, name, phone, address, hotel_name, isApproved)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
          [r.username, r.password, r.name, r.phone, r.address, r.hotel_name]
        );
      } else if (role === 'buyer') {
        await pool.query(
          `INSERT INTO buyers (username, password, name, phone, address, ngo_name, isApproved)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
          [r.username, r.password, r.name, r.phone, r.address, r.ngo_name]
        );
      } else if (role === 'volunteer') {
        await pool.query(
          `INSERT INTO volunteers (username, password, name, phone, vehicle_type, isApproved)
           VALUES (?, ?, ?, ?, ?, 1)`,
          [r.username, r.password, r.name, r.phone, r.vehicle_type]
        );
      }

      await pool.query(
        `DELETE FROM ${approvalTable} WHERE id = ?`,
        [id]
      );

      return res.json({ success: true, action: 'approved' });
    } else if (decision === 'reject') {
      const [result] = await pool.query(
        `DELETE FROM ${approvalTable} WHERE id = ?`,
        [id]
      );
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Request not found' });
      }
      return res.json({ success: true, action: 'rejected' });
    }

    return res.status(400).json({ error: 'Invalid decision' });
  } catch (e) {
    console.error('Decision update error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ========== SIGNUP ENDPOINTS ==========
app.post('/signup/seller', async (req, res) => {
  const { username, password, name, phone, address, hotel_name } = req.body;
  console.log('Seller signup attempt:', username);
  try {
    const [result] = await pool.query(
      `INSERT INTO approval_sellers (username, password, name, phone, address, hotel_name)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [username, password, name, phone, address, hotel_name]
    );
    console.log('Seller signup success, approval id =', result.insertId);
    res.json({ success: true, id: result.insertId });
  } catch (e) {
    console.error('Seller signup error:', e);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

app.post('/signup/buyer', async (req, res) => {
  const { username, password, name, phone, address, ngo_name } = req.body;
  console.log('Buyer signup attempt:', username);
  try {
    const [result] = await pool.query(
      `INSERT INTO approval_buyers (username, password, name, phone, address, ngo_name)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [username, password, name, phone, address, ngo_name]
    );
    console.log('Buyer signup success, approval id =', result.insertId);
    res.json({ success: true, id: result.insertId });
  } catch (e) {
    console.error('Buyer signup error:', e);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

app.post('/signup/volunteer', async (req, res) => {
  const { username, password, name, phone, vehicle_type } = req.body;
  console.log('Volunteer signup attempt:', username);
  try {
    const [result] = await pool.query(
      `INSERT INTO approval_volunteers (username, password, name, phone, vehicle_type)
       VALUES (?, ?, ?, ?, ?)`,
      [username, password, name, phone, vehicle_type]
    );
    console.log('Volunteer signup success, approval id =', result.insertId);
    res.json({ success: true, id: result.insertId });
  } catch (e) {
    console.error('Volunteer signup error:', e);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// ========== SELLER ENDPOINTS ==========
app.post('/seller/login', async (req, res) => {
  const { username, password } = req.body;
  console.log('Seller login attempt:', username);
  try {
    const [rows] = await pool.query(
      'SELECT * FROM sellers WHERE username = ? AND password = ? AND isApproved = 1',
      [username, password]
    );
    if (rows.length === 0) {
      console.log('Seller invalid credentials or not approved');
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials or not approved',
      });
    }
    console.log('Seller login success, id =', rows[0].id);
    res.json({ success: true, seller: rows[0] });
  } catch (e) {
    console.error('Seller login error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Seller adds food item
app.post('/seller/food', async (req, res) => {
  const {
    seller_id,
    name,
    quantity,
    price,
    expiry,
    description,
    location_lat,
    location_lng,
  } = req.body;

  console.log('Incoming /seller/food body:', req.body);

  try {
    const qtyNum = Number(quantity);
    const priceNum = Number(price);

    if (!seller_id || !name || isNaN(qtyNum) || isNaN(priceNum) || !expiry) {
      console.log('Validation failed for /seller/food');
      return res
        .status(400)
        .json({ success: false, error: 'Invalid or missing fields' });
    }

    const [result] = await pool.query(
      `INSERT INTO food_items
       (seller_id, name, quantity, price_per_item, expiry_time, is_available)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [seller_id, name, qtyNum, priceNum, expiry]
    );

    console.log('Food item inserted, id =', result.insertId);
    res.json({ success: true, id: result.insertId });
  } catch (e) {
    console.error('Add food error details:', e);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

app.get('/seller/food/:seller_id', async (req, res) => {
  const { seller_id } = req.params;
  try {
    const [rows] = await pool.query(
      'SELECT * FROM food_items WHERE seller_id = ? ORDER BY id DESC',
      [seller_id]
    );
    res.json(rows);
  } catch (e) {
    console.error('Get seller food error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update food quantity (PATCH)
app.patch('/food/:id', async (req, res) => {
  const { id } = req.params;
  const { quantity } = req.body;
  
  try {
    const qtyNum = Number(quantity);
    if (isNaN(qtyNum)) {
      return res.status(400).json({ error: 'Invalid quantity' });
    }
    
    const [result] = await pool.query(
      'UPDATE food_items SET quantity = ? WHERE id = ?',
      [qtyNum, id]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Food item not found' });
    }
    
    res.json({ success: true });
  } catch (e) {
    console.error('Update food error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// List available food for buyers/volunteers
app.get('/food', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT fi.*, s.name as seller_name, s.hotel_name, s.phone as seller_phone
      FROM food_items fi 
      JOIN sellers s ON fi.seller_id = s.id 
      WHERE fi.is_available = 1 
      ORDER BY fi.id DESC
    `);
    res.json(rows);
  } catch (e) {
    console.error('Get food error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ========== VOLUNTEER ENDPOINTS ==========
app.post('/volunteer/login', async (req, res) => {
  const { username, password } = req.body;
  console.log('Volunteer login attempt:', username);
  try {
    const [rows] = await pool.query(
      'SELECT * FROM volunteers WHERE username = ? AND password = ? AND isApproved = 1',
      [username, password]
    );
    if (rows.length === 0) {
      console.log('Volunteer invalid credentials or not approved');
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials or not approved',
      });
    }
    console.log('Volunteer login success, id =', rows[0].id);
    res.json({ success: true, volunteer: rows[0] });
  } catch (e) {
    console.error('Volunteer login error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Volunteer: open deliveries (optional)
app.get('/deliveries/open', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT o.*, fi.name as food_name, fi.quantity, b.name as buyer_name, b.phone as buyer_phone, s.name as seller_name
      FROM orders o
      JOIN food_items fi ON o.food_id = fi.id
      JOIN buyers b ON o.buyer_id = b.id
      JOIN sellers s ON fi.seller_id = s.id
      WHERE o.status = 'pending'
    `);
    res.json(rows);
  } catch (e) {
    console.error('Get open deliveries error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/deliveries/:id/claim', async (req, res) => {
  const { id } = req.params;
  const { volunteer_id } = req.body;
  try {
    const [result] = await pool.query(
      'UPDATE orders SET volunteer_id = ?, status = "claimed" WHERE id = ? AND status = "pending"',
      [volunteer_id, id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Delivery not found or already claimed' });
    }
    res.json({ success: true });
  } catch (e) {
    console.error('Claim delivery error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});
app.get('/api/orders', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, username, items, total_amount, delivery_address, order_status, created_at FROM orders ORDER BY created_at DESC'
    );
    console.log('API /api/orders rows:', rows.length);
    res.json(rows);
  } catch (error) {
    console.error('Volunteer orders fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});


app.listen(PORT, () => {
  console.log(`🚀 ResQ API running on http://localhost:${PORT}`);
  console.log(`📊 Test endpoint: http://localhost:${PORT}/`);
});
