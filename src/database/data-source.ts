import 'reflect-metadata';
import 'dotenv/config';
import { DataSource } from 'typeorm';
import { validateDatabaseEnvironment } from '../config/environment';
import { databaseOptions } from './database-options';

export default new DataSource(databaseOptions(validateDatabaseEnvironment(process.env)));
