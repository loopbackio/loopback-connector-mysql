'use strict';

const POSIX_NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EHOSTUNREACH',
]);

function coalesce(...values) {
  for (const v of values) {
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

function extractErrorNumber(err) {
  return coalesce(
    err.errno,
    err.err && err.err.errno,
    err.cause && err.cause.errno,
  );
}

function extractErrorCode(err) {
  return coalesce(
    err.code,
    err.err && err.err.code,
    err.cause && err.cause.code,
  );
}

/**
 * Normalizes MySQL/MariaDB error numbers and connection errors
 * to standard, protocol-neutral domain codes.
 */
module.exports = function normalizeMysqlError(err) {
  if (!err || typeof err !== 'object') return err;

  const errno = extractErrorNumber(err);
  const rawCode = extractErrorCode(err);

  if (typeof errno === 'number') {
    switch (errno) {
      // 1. Data Integrity & Constraints
      case 1062: // ER_DUP_ENTRY
        err.domainCode = 'UNIQUE_CONSTRAINT_VIOLATION';
        return err;
      case 1215: // ER_CANNOT_ADD_FOREIGN
      case 1216: // ER_NO_REFERENCED_ROW
      case 1217: // ER_ROW_IS_REFERENCED
      case 1451: // ER_ROW_IS_REFERENCED_2
      case 1452: // ER_NO_REFERENCED_ROW_2
        err.domainCode = 'FOREIGN_KEY_VIOLATION';
        return err;
      case 1048: // ER_BAD_NULL_ERROR
      case 1364: // ER_NO_DEFAULT_FOR_FIELD
        err.domainCode = 'NOT_NULL_VIOLATION';
        return err;
      case 3819: // ER_CHECK_CONSTRAINT_VIOLATED
        err.domainCode = 'CHECK_CONSTRAINT_VIOLATION';
        return err;

      // 2. Schema & Object Definitions
      case 1051: // ER_BAD_TABLE_ERROR
      case 1146: // ER_NO_SUCH_TABLE
        err.domainCode = 'TABLE_NOT_FOUND';
        return err;
      case 1054: // ER_BAD_FIELD_ERROR
        err.domainCode = 'COLUMN_NOT_FOUND';
        return err;
      case 3105: // MySQL generated column value disallowed
      case 1906: // MariaDB generated column value disallowed
        err.domainCode = 'GENERATED_COLUMN_VIOLATION';
        return err;

      // 3. Data Formatting, Range & Types
      case 1264: // ER_WARN_DATA_OUT_OF_RANGE
      case 1265: // WARN_DATA_TRUNCATED
      case 1366: // ER_TRUNCATED_WRONG_VALUE_FOR_FIELD
      case 1406: // ER_DATA_TOO_LONG
        err.domainCode = 'DATA_TYPE_MISMATCH';
        return err;

      // 4. Concurrency & Execution
      case 1205: // ER_LOCK_WAIT_TIMEOUT
      case 1213: // ER_LOCK_DEADLOCK
        err.domainCode = 'LOCK_CONFLICT';
        return err;
      case 1907: // Query timeout
      case 3024: // ER_QUERY_TIMEOUT / statement timeout
        err.domainCode = 'QUERY_TIMEOUT';
        return err;
      case 1064: // ER_PARSE_ERROR
        err.domainCode = 'SYNTAX_ERROR';
        return err;

      // 5. Infrastructure, Connection & MySQL Network Errors
      case 1040: // ER_CON_COUNT_ERROR
      case 1053: // ER_SERVER_SHUTDOWN / connection lost
      case 2002: // CR_CONNECTION_ERROR
      case 2003: // CR_CONN_HOST_ERROR
      case 2006: // CR_SERVER_GONE_ERROR
      case 2013: // CR_SERVER_LOST
        err.domainCode = 'CONNECTION_FAILURE';
        return err;
    }
  }

  if (typeof rawCode === 'string' && POSIX_NETWORK_CODES.has(rawCode)) {
    err.domainCode = 'CONNECTION_FAILURE';
  }

  return err;
};
