import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

async function createDatabase() {
    // Connect to default 'postgres' database to create our database
    const pool = new Pool({
        user: process.env.DB_USER || 'postgres',
        host: process.env.DB_HOST || 'localhost',
        database: 'postgres', // Connect to default database
        password: process.env.DB_PASSWORD || 'postgres',
        port: parseInt(process.env.DB_PORT || '5432'),
        ssl: false,
    });

    try {
        console.log('Checking if taskspace database exists...');

        // Check if database exists
        const result = await pool.query(
            "SELECT 1 FROM pg_database WHERE datname = 'taskspace'"
        );

        if (result.rows.length === 0) {
            console.log('Creating taskspace database...');
            await pool.query('CREATE DATABASE taskspace');
            console.log('✓ Database created successfully!');
        } else {
            console.log('✓ Database already exists');
        }

    } catch (error) {
        console.error('Error:', error);
        process.exit(1);
    } finally {
        await pool.end();
    }
}

createDatabase();
