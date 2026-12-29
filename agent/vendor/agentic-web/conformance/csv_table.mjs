// Reads and writes CSV text, such as a Devpost submissions export.

/**
 * Parses and formats CSV as RFC 4180 describes it.
 *
 * Fields may be quoted, quoted fields may hold commas, line breaks and doubled quotes,
 * and lines may end in CRLF or LF. A byte order mark at the start is dropped.
 *
 * A written value that a spreadsheet would run as a formula gets a ' in front, so it
 * shows as text. plain() takes that ' off a value read back from such a file.
 */
export class CsvTable {
  /**
   * A value a spreadsheet reads as a formula: it starts with =, +, -, @, a tab or a
   * carriage return, after any ' already in front.
   */
  static FORMULA_START = /^'*[=+\-@\t\r]/;

  /**
   * Parse CSV text into rows of fields.
   *
   * :param text: The CSV text.
   * :return: The rows, each a list of strings. Blank lines are left out.
   */
  static parse(text) {
    const source = String(text).replace(/^﻿/, "");
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    let index = 0;
    while (index < source.length) {
      const char = source[index];
      if (quoted) {
        if (char === "\"" && source[index + 1] === "\"") {
          field += "\"";
          index += 2;
          continue;
        }
        if (char === "\"") {
          quoted = false;
        } else {
          field += char;
        }
        index += 1;
        continue;
      }
      if (char === "\"") {
        quoted = true;
      } else if (char === ",") {
        row.push(field);
        field = "";
      } else if (char === "\n" || char === "\r") {
        row.push(field);
        CsvTable.keep(rows, row);
        row = [];
        field = "";
        // Treat CRLF as one line break.
        if (char === "\r" && source[index + 1] === "\n") {
          index += 1;
        }
      } else {
        field += char;
      }
      index += 1;
    }
    row.push(field);
    CsvTable.keep(rows, row);
    return rows;
  }

  /**
   * Add a row unless it is blank.
   *
   * :param rows: The rows so far.
   * :param row: The row just read.
   */
  static keep(rows, row) {
    if (row.length === 1 && row[0] === "") {
      return;
    }
    rows.push(row);
  }

  /**
   * Format rows as CSV text.
   *
   * :param rows: The rows, each a list of values.
   * :return: The CSV text, one line per row, ending in a line break.
   */
  static format(rows) {
    const lines = [];
    for (const row of rows) {
      const cells = [];
      for (const value of row) {
        cells.push(CsvTable.cell(value));
      }
      lines.push(cells.join(","));
    }
    return `${lines.join("\n")}\n`;
  }

  /**
   * Quote one value when it needs it, with a ' in front when a spreadsheet would run it as
   * a formula.
   *
   * :param value: The value.
   * :return: The CSV field.
   */
  static cell(value) {
    let text = value === null || value === undefined ? "" : String(value);
    // A site's name or text can start with "=" and run as a formula when a judge opens
    // the file. A value already starting with ' gets one more, so plain() can undo it.
    if (CsvTable.FORMULA_START.test(text)) {
      text = `'${text}`;
    }
    if (/[",\r\n]/.test(text)) {
      return `"${text.replaceAll("\"", "\"\"")}"`;
    }
    return text;
  }

  /**
   * Take off the ' that cell() put in front of a value, so a field read back from a file
   * this class wrote is the value that was written.
   *
   * :param value: A field from parse().
   * :return: The value as it was before cell().
   */
  static plain(value) {
    const text = String(value);
    if (text.startsWith("'") && CsvTable.FORMULA_START.test(text.slice(1))) {
      return text.slice(1);
    }
    return text;
  }
}
