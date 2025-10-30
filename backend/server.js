const express = require('express');
const cors = require('cors');
const XLSX = require('xlsx');
const { ChatOpenAI } = require('@langchain/openai');
const { OpenAIEmbeddings } = require('@langchain/openai');
const { PromptTemplate } = require('@langchain/core/prompts');
const { StringOutputParser } = require('@langchain/core/output_parsers');

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

let excelData = {};
let dataSummary = {};
let columnStats = {};
let vectorStore = null;

// Configuration - Replace with your OpenAI API key
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

function preprocessData(sheetData, sheetName) {
  return sheetData.map((row, index) => {
    const processedRow = { ...row, _sheet: sheetName, _id: `${sheetName}_${index}` };
    
    Object.keys(processedRow).forEach(key => {
      if (processedRow[key] === null || processedRow[key] === undefined) {
        processedRow[key] = '';
      } else {
        processedRow[key] = String(processedRow[key]);
      }
    });
    
    return processedRow;
  });
}

function calculateColumnStats(sheets) {
  const stats = {};
  
  Object.keys(sheets).forEach(sheetName => {
    stats[sheetName] = {};
    const sheetData = sheets[sheetName];
    
    if (sheetData.length === 0) return;
    
    const columns = Object.keys(sheetData[0]).filter(key => !key.startsWith('_'));
    
    columns.forEach(column => {
      const values = sheetData.map(row => row[column]).filter(val => val);
      const numericValues = values.filter(val => !isNaN(parseFloat(val))).map(Number);
      
      stats[sheetName][column] = {
        type: numericValues.length > values.length * 0.5 ? 'numeric' : 'text',
        uniqueValues: [...new Set(values)].length,
        sampleValues: [...new Set(values)].slice(0, 10),
        isNumeric: numericValues.length > 0,
        range: numericValues.length > 0 ? {
          min: Math.min(...numericValues),
          max: Math.max(...numericValues),
          avg: numericValues.reduce((a, b) => a + b, 0) / numericValues.length
        } : null
      };
    });
  });
  
  return stats;
}

function generateDataSummary(sheets) {
  const summary = {};
  
  Object.keys(sheets).forEach(sheetName => {
    const sheetData = sheets[sheetName];
    if (sheetData.length === 0) {
      summary[sheetName] = 'No data available';
      return;
    }
    
    const columns = Object.keys(sheetData[0]);
    const sampleRows = sheetData.slice(0, 3);
    const numericColumns = columns.filter(col => 
      sheetData.some(row => !isNaN(parseFloat(row[col])) && isFinite(row[col]))
    );
    
    summary[sheetName] = {
      rowCount: sheetData.length,
      columns: columns,
      numericColumns: numericColumns,
      sample: sampleRows,
      description: `Sheet with ${sheetData.length} rows and ${columns.length} columns including ${numericColumns.length} numeric fields`
    };
  });
  
  return summary;
}

async function loadExcelData() {
  try {
    const fs = require('fs');
    const filePath = 'Mandovidata.xlsx';
    
    if (!fs.existsSync(filePath)) {
      console.error(`Excel file not found at: ${filePath}`);
      console.log('Current directory:', process.cwd());
      console.log('Files in directory:', fs.readdirSync('.'));
      throw new Error(`Excel file not found: ${filePath}`);
    }

    const workbook = XLSX.readFile(filePath);
    
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('No sheets found in Excel file');
    }

    console.log(`Found ${workbook.SheetNames.length} sheets:`, workbook.SheetNames);

    const rawData = {
      sheet1: XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { raw: false, defval: '' }),
      sheet2: workbook.SheetNames.length > 1 ? 
        XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[1]], { raw: false, defval: '' }) : [],
      sheet3: workbook.SheetNames.length > 2 ? 
        XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[2]], { raw: false, defval: '' }) : []
    };720558251

    excelData = {
      sheet1: preprocessData(rawData.sheet1, 'sheet1'),
      sheet2: preprocessData(rawData.sheet2, 'sheet2'),
      sheet3: preprocessData(rawData.sheet3, 'sheet3')
    };

    dataSummary = generateDataSummary(excelData);
    columnStats = calculateColumnStats(excelData);

    console.log('Excel data loaded successfully');
    console.log(`Sheet1: ${excelData.sheet1.length} records`);
    console.log(`Sheet2: ${excelData.sheet2.length} records`);
    console.log(`Sheet3: ${excelData.sheet3.length} records`);

  } catch (error) {
    console.error('Error loading Excel file:', error.message);
    excelData = {
      sheet1: [],
      sheet2: [],
      sheet3: []
    };
    dataSummary = {};
    columnStats = {};
  }
}

// Initialize OpenAI LLM - using GPT-4 for best results
const llm = new ChatOpenAI({
  apiKey: OPENAI_API_KEY,
  modelName: "o3",
  // temperature: 0.1,
  maxTokens: 4000,
});

// Initialize OpenAI Embeddings
const embeddings = new OpenAIEmbeddings({
  apiKey: OPENAI_API_KEY,
  modelName: "text-embedding-3-small", // or "text-embedding-ada-002"
});

// Simple in-memory vector store
class SimpleVectorStore {
  constructor() {
    this.vectors = [];
    this.documents = [];
  }

  async addDocuments(docs) {
    console.log(`Creating embeddings for ${docs.length} documents...`);
    
    // Process in batches to avoid rate limits
    const batchSize = 100; // OpenAI allows larger batches
    for (let i = 0; i < docs.length; i += batchSize) {
      const batch = docs.slice(i, i + batchSize);
      const texts = batch.map(doc => doc.text);
      
      try {
        const batchVectors = await embeddings.embedDocuments(texts);
        
        batch.forEach((doc, idx) => {
          this.vectors.push(batchVectors[idx]);
          this.documents.push(doc);
        });
        
        console.log(`Processed ${Math.min(i + batchSize, docs.length)}/${docs.length} documents`);
        
        // Small delay between batches
        if (i + batchSize < docs.length) {
          await new Promise(resolve => setTimeout(resolve, 200));
        }
      } catch (error) {
        console.error(`Error processing batch ${i}-${i + batchSize}:`, error.message);
      }
    }
    
    console.log(`Total vectors created: ${this.vectors.length}`);
  }

  async similaritySearch(query, k = 10) {
    if (this.vectors.length === 0) {
      return [];
    }

    try {
      const queryVector = await embeddings.embedQuery(query);
      
      const similarities = this.vectors.map((vector, idx) => ({
        document: this.documents[idx],
        similarity: this.cosineSimilarity(queryVector, vector),
        index: idx
      }));

      return similarities
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, k);
    } catch (error) {
      console.error('Error in similarity search:', error);
      return [];
    }
  }

  cosineSimilarity(vecA, vecB) {
    const dotProduct = vecA.reduce((sum, a, idx) => sum + a * vecB[idx], 0);
    const magnitudeA = Math.sqrt(vecA.reduce((sum, a) => sum + a * a, 0));
    const magnitudeB = Math.sqrt(vecB.reduce((sum, b) => sum + b * b, 0));
    return dotProduct / (magnitudeA * magnitudeB);
  }
}

class AdvancedDataRetriever {
  constructor(excelData, dataSummary, columnStats) {
    this.excelData = excelData;
    this.dataSummary = dataSummary;
    this.columnStats = columnStats;
  }

  // 1. Exact match search
  exactMatchSearch(query, limit) {
    const results = [];
    const queryLower = query.toLowerCase();

    Object.keys(this.excelData).forEach(sheetName => {
      this.excelData[sheetName].forEach((row, index) => {
        const rowStr = JSON.stringify(row).toLowerCase();
        if (rowStr.includes(queryLower)) {
          results.push({
            sheet: sheetName,
            rowIndex: index,
            row: row,
            matchType: 'exact',
            score: 1.0
          });
        }
      });
    });

    return results.slice(0, limit);
  }

  // 2. Keyword-based fuzzy search
  keywordSearch(query, limit) {
    const keywords = query.toLowerCase().split(/\s+/).filter(word => word.length > 2);
    const results = [];

    Object.keys(this.excelData).forEach(sheetName => {
      this.excelData[sheetName].forEach((row, index) => {
        const rowText = JSON.stringify(row).toLowerCase();
        const keywordMatches = keywords.filter(keyword => rowText.includes(keyword));
        
        if (keywordMatches.length > 0) {
          results.push({
            sheet: sheetName,
            rowIndex: index,
            row: row,
            matchType: 'keyword',
            matchScore: keywordMatches.length / keywords.length,
            matchedKeywords: keywordMatches
          });
        }
      });
    });

    return results
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, limit);
  }

  // 3. Column-based search
  columnBasedSearch(query, limit) {
    const results = [];
    const queryLower = query.toLowerCase();

    Object.keys(this.excelData).forEach(sheetName => {
      const sheetData = this.excelData[sheetName];
      if (!sheetData || sheetData.length === 0) return;

      const columns = Object.keys(sheetData[0]).filter(key => !key.startsWith('_'));
      
      const matchedColumns = columns.filter(col => 
        col.toLowerCase().includes(queryLower) ||
        this.columnStats[sheetName]?.[col]?.sampleValues?.some(val => 
          val.toLowerCase().includes(queryLower)
        )
      );

      if (matchedColumns.length > 0) {
        sheetData.forEach((row, index) => {
          matchedColumns.forEach(column => {
            if (row[column].toLowerCase().includes(queryLower)) {
              results.push({
                sheet: sheetName,
                rowIndex: index,
                row: row,
                matchType: 'column',
                matchedColumn: column,
                matchedValue: row[column],
                score: 0.9
              });
            }
          });
        });
      }
    });

    return results.slice(0, limit);
  }

  // 4. Numeric range search
  numericRangeSearch(query, limit) {
    const results = [];
    const numberMatches = query.match(/\d+\.?\d*/g);
    
    if (!numberMatches) return results;

    const numbers = numberMatches.map(Number);
    const minNum = Math.min(...numbers);
    const maxNum = Math.max(...numbers);

    Object.keys(this.excelData).forEach(sheetName => {
      const sheetData = this.excelData[sheetName];
      const stats = this.columnStats[sheetName] || {};

      Object.keys(stats).forEach(column => {
        if (stats[column].isNumeric) {
          sheetData.forEach((row, index) => {
            const val = parseFloat(row[column]);
            if (!isNaN(val) && val >= minNum && val <= maxNum) {
              results.push({
                sheet: sheetName,
                rowIndex: index,
                row: row,
                matchType: 'numeric',
                matchedColumn: column,
                matchedValue: val,
                score: 0.85
              });
            }
          });
        }
      });
    });

    return results.slice(0, limit);
  }

  // 5. Related rows search
  relatedRowsSearch(query, limit) {
    const seedResults = this.keywordSearch(query, 5);
    const relatedResults = new Map();

    seedResults.forEach(seedRow => {
      const seedSheet = seedRow.sheet;
      const seedData = this.excelData[seedSheet];
      
      seedData.forEach((row, index) => {
        const similarity = this.calculateRowSimilarity(seedRow.row, row);
        if (similarity > 0.3) {
          const key = `${seedSheet}_${index}`;
          relatedResults.set(key, {
            sheet: seedSheet,
            rowIndex: index,
            row: row,
            matchType: 'related',
            similarity: similarity
          });
        }
      });
    });

    return Array.from(relatedResults.values())
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);
  }

  // 6. Vector semantic search
  async vectorSemanticSearch(query, limit = 15) {
    if (!vectorStore || vectorStore.vectors.length === 0) {
      console.log('Vector store not initialized');
      return [];
    }

    try {
      const similarDocs = await vectorStore.similaritySearch(query, limit);
      
      return similarDocs.map(doc => ({
        sheet: doc.document.metadata.sheet,
        rowIndex: doc.document.metadata.rowIndex,
        row: doc.document.metadata.row,
        matchType: 'vector_semantic',
        similarity: doc.similarity,
        score: doc.similarity
      }));
    } catch (error) {
      console.error('Error in vector search:', error);
      return [];
    }
  }

  // 7. Aggregate statistical search
  aggregateStatisticalSearch(query, limit) {
    const results = [];
    const queryLower = query.toLowerCase();
    
    const aggKeywords = {
      sum: ['total', 'sum', 'add', 'combined'],
      avg: ['average', 'mean', 'avg'],
      max: ['maximum', 'highest', 'max', 'largest', 'biggest'],
      min: ['minimum', 'lowest', 'min', 'smallest'],
      count: ['count', 'number of', 'how many']
    };

    let aggType = null;
    for (const [type, keywords] of Object.entries(aggKeywords)) {
      if (keywords.some(kw => queryLower.includes(kw))) {
        aggType = type;
        break;
      }
    }

    if (!aggType) return results;

    Object.keys(this.excelData).forEach(sheetName => {
      const sheetData = this.excelData[sheetName];
      const stats = this.columnStats[sheetName] || {};

      Object.keys(stats).forEach(column => {
        if (stats[column].isNumeric) {
          const values = sheetData
            .map(row => parseFloat(row[column]))
            .filter(val => !isNaN(val));

          if (values.length > 0) {
            let aggValue;
            switch (aggType) {
              case 'sum':
                aggValue = values.reduce((a, b) => a + b, 0);
                break;
              case 'avg':
                aggValue = values.reduce((a, b) => a + b, 0) / values.length;
                break;
              case 'max':
                aggValue = Math.max(...values);
                break;
              case 'min':
                aggValue = Math.min(...values);
                break;
              case 'count':
                aggValue = values.length;
                break;
            }

            results.push({
              sheet: sheetName,
              matchType: 'aggregate',
              aggregationType: aggType,
              column: column,
              value: aggValue,
              count: values.length,
              score: 0.95
            });
          }
        }
      });
    });

    return results.slice(0, limit);
  }

  // 8. Pattern matching search
  patternMatchSearch(query, limit) {
    const results = [];
    
    const patterns = {
      email: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/,
      phone: /\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/,
      date: /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/,
      url: /\bhttps?:\/\/[^\s]+\b/,
      zipcode: /\b\d{5}(-\d{4})?\b/
    };

    let detectedPattern = null;
    for (const [patternName, regex] of Object.entries(patterns)) {
      if (query.toLowerCase().includes(patternName) || regex.test(query)) {
        detectedPattern = { name: patternName, regex: regex };
        break;
      }
    }

    if (!detectedPattern) return results;

    Object.keys(this.excelData).forEach(sheetName => {
      this.excelData[sheetName].forEach((row, index) => {
        Object.keys(row).forEach(column => {
          if (!column.startsWith('_') && detectedPattern.regex.test(row[column])) {
            results.push({
              sheet: sheetName,
              rowIndex: index,
              row: row,
              matchType: 'pattern',
              patternType: detectedPattern.name,
              matchedColumn: column,
              matchedValue: row[column],
              score: 0.88
            });
          }
        });
      });
    });

    return results.slice(0, limit);
  }

  // 9. Cross-sheet relationship search
  crossSheetSearch(query, limit) {
    const results = [];
    const queryLower = query.toLowerCase();

    const sheetColumns = {};
    Object.keys(this.excelData).forEach(sheetName => {
      if (this.excelData[sheetName].length > 0) {
        sheetColumns[sheetName] = Object.keys(this.excelData[sheetName][0])
          .filter(key => !key.startsWith('_'));
      }
    });

    const commonColumns = Object.keys(sheetColumns).reduce((common, sheetName) => {
      return sheetColumns[sheetName].filter(col => 
        Object.keys(sheetColumns).every(s => 
          s === sheetName || sheetColumns[s].includes(col)
        )
      );
    }, []);

    if (commonColumns.length === 0) return results;

    const valueMap = new Map();
    
    Object.keys(this.excelData).forEach(sheetName => {
      this.excelData[sheetName].forEach((row, index) => {
        commonColumns.forEach(column => {
          const value = row[column].toLowerCase();
          if (value.includes(queryLower)) {
            if (!valueMap.has(value)) {
              valueMap.set(value, []);
            }
            valueMap.get(value).push({
              sheet: sheetName,
              rowIndex: index,
              row: row,
              column: column
            });
          }
        });
      });
    });

    valueMap.forEach((matches, value) => {
      if (matches.length > 1) {
        matches.forEach(match => {
          results.push({
            ...match,
            matchType: 'cross_sheet',
            commonValue: value,
            totalOccurrences: matches.length,
            score: 0.92
          });
        });
      }
    });

    return results.slice(0, limit);
  }

  calculateRowSimilarity(row1, row2) {
    let matches = 0;
    let total = 0;

    Object.keys(row1).forEach(key => {
      if (!key.startsWith('_')) {
        total++;
        if (String(row1[key]).toLowerCase() === String(row2[key]).toLowerCase()) {
          matches++;
        }
      }
    });

    return total > 0 ? matches / total : 0;
  }

  // Enhanced combined search with all strategies
  async getOptimalData(query, maxRows = 30) {
    const allResults = new Map();

    const strategies = [
      { results: this.exactMatchSearch(query, 10), weight: 1.0 },
      { results: await this.vectorSemanticSearch(query, 15), weight: 0.98 },
      { results: this.columnBasedSearch(query, 10), weight: 0.95 },
      { results: this.aggregateStatisticalSearch(query, 10), weight: 0.93 },
      { results: this.crossSheetSearch(query, 10), weight: 0.90 },
      { results: this.patternMatchSearch(query, 10), weight: 0.88 },
      { results: this.numericRangeSearch(query, 10), weight: 0.85 },
      { results: this.keywordSearch(query, 15), weight: 0.80 },
      { results: this.relatedRowsSearch(query, 10), weight: 0.70 }
    ];

    for (const { results, weight } of strategies) {
      results.forEach(result => {
        const key = result.row ? `${result.sheet}_${result.rowIndex}` : 
                    `${result.sheet}_agg_${result.column || 'unknown'}`;
        
        if (!allResults.has(key)) {
          allResults.set(key, {
            ...result,
            combinedScore: (result.score || result.matchScore || result.similarity || 0.5) * weight
          });
        } else {
          const existing = allResults.get(key);
          existing.combinedScore += (result.score || result.matchScore || result.similarity || 0.5) * weight * 0.5;
        }
      });
    }

    return Array.from(allResults.values())
      .sort((a, b) => b.combinedScore - a.combinedScore)
      .slice(0, maxRows);
  }

  getDataSummary() {
    return this.dataSummary;
  }

  getColumnStats() {
    return this.columnStats;
  }
}

let dataRetriever = null;

async function initializeVectorStore() {
  console.log('Initializing vector store with OpenAI embeddings...');
  vectorStore = new SimpleVectorStore();
  
  const documents = [];
  
  Object.keys(excelData).forEach(sheetName => {
    excelData[sheetName].forEach((row, index) => {
      const columns = Object.keys(row).filter(key => !key.startsWith('_'));
      const textContent = columns
        .map(col => `${col}: ${row[col]}`)
        .join(', ');
      
      documents.push({
        text: textContent,
        metadata: {
          sheet: sheetName,
          rowIndex: index,
          row: row
        }
      });
    });
  });
  
  if (documents.length > 0) {
    await vectorStore.addDocuments(documents);
    console.log(`✅ Vector store initialized with ${documents.length} documents`);
  } else {
    console.log('⚠️  No documents to add to vector store');
  }
}

async function createAnalysisPrompt(query) {
  if (!dataRetriever) {
    dataRetriever = new AdvancedDataRetriever(excelData, dataSummary, columnStats);
  }

  const relevantData = await dataRetriever.getOptimalData(query);
  console.log(`Retrieved ${relevantData.length} data points for query: "${query}"`);
  
  const dataSummary = dataRetriever.getDataSummary();
  const colStats = dataRetriever.getColumnStats();

  const dataBySheet = {};
  relevantData.forEach(item => {
    if (!dataBySheet[item.sheet]) {
      dataBySheet[item.sheet] = [];
    }
    dataBySheet[item.sheet].push({
      ...(item.row || {}),
      _matchType: item.matchType,
      _score: item.combinedScore,
      ...(item.aggregationType && { _aggregation: `${item.aggregationType}(${item.column}) = ${item.value}` })
    });
  });

  const dataContext = Object.keys(dataBySheet)
    .map(sheetName => `
${sheetName.toUpperCase()} (${dataBySheet[sheetName].length} relevant rows):
${JSON.stringify(dataBySheet[sheetName], null, 2)}
    `).join('\n');

    console.log(dataContext);

  return `
You are an expert data analyst with advanced retrieval capabilities, including OpenAI vector embeddings, semantic search, and cross-sheet data analysis.

INSTRUCTIONS:
1. Identify and fetch data from the relevant sheet(s) and row(s) for the user query.
2. Apply all **user-specified filters first** (e.g., month, cost center, category, sub-head) before performing calculations.
3. Use **all relevant data**, prioritizing higher-scored semantic matches but also including exact matches.
4. Leverage **semantic vector matches** alongside exact keyword matches for completeness.
5. Reference **cross-sheet relationships** if applicable.
6. Perform **all calculations** (sum, average, divide, multiply, subtract, etc.) **only after finalizing the filtered dataset**.
7. For sums or aggregations, show **step-by-step calculation verification** before returning final totals.
8. **Double-check all numeric computations** manually or programmatically before including in the response.
9. Include **aggregated statistics** (sum, average, min, max) wherever meaningful.
10. Provide **clear, actionable insights**, explicitly referencing the data points used.
11. If **no relevant data is found**, respond strictly: "I don't have data for this query."
12. Ensure the **output is strictly valid JSON**, with no extra text outside the JSON structure.
13. Include a **confidence rating** based on data coverage and match scores.
14. Use calculator to calculate the mathematical operations.
15. Follow BODMAS Rule whenever you are performing some calculations.

DATA PROVIDED:
- DATA SUMMARY: ${JSON.stringify(dataSummary, null, 2)}
- COLUMN STATISTICS: ${JSON.stringify(colStats, null, 2)}
- RELEVANT DATA (retrieved via advanced strategies including OpenAI embeddings): ${dataContext}

USER QUERY: "${query}"

RESPONSE FORMAT (JSON only):
{
  "answer": "Detailed analysis referencing relevant data points, applied filters, and step-by-step calculations (all totals verified at least twice).",
  "chart": {
    "type": "bar|line|pie|doughnut|none",
    "labels": ["Label1", "Label2", ...],
    "values": [value1, value2, ...],
    "title": "Descriptive Chart Title"
  },
  "retrievalStrategy": "Semantic search, exact match, aggregation, cross-sheet reference, etc.",
  "dataPointsUsed": ${relevantData.length},
  "confidence": "high|medium|low",
  "data_limitations": ["Any limitations, gaps, or assumptions in available data."],
  "recommendations": ["Actionable insights derived from the analysis."]
}

IMPORTANT: Return **only valid JSON**. Do not include explanations, commentary, or any additional text outside the JSON.
`;
}

function parseResponse(text) {
  try {
    let cleanText = text.trim();
    
    cleanText = cleanText.replace(/```json\s*/g, '').replace(/```\s*/g, '');
    cleanText = cleanText.replace(/^JSON\s*:\s*/i, '');
    
    const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const jsonString = jsonMatch[0];
      const response = JSON.parse(jsonString);
      
      if (!response.answer) {
        response.answer = "Analysis completed based on available data.";
      }
      
      if (!response.chart || response.chart.type === "none") {
        response.chart = null;
      } else if (!response.chart.labels || !response.chart.values) {
        response.chart = null;
      }
      
      return response;
    }
    
    return {
      answer: cleanText,
      chart: null,
      confidence: "low",
      data_limitations: ["Could not parse structured response"],
      recommendations: []
    };
    
  } catch (error) {
    console.error('Error parsing response:', error);
    return {
      answer: `Analysis: ${text}`,
      chart: null,
      confidence: "low",
      data_limitations: ["Response parsing failed"],
      recommendations: ["Please try rephrasing your question"]
    };
  }
}

app.post('/query', async (req, res) => {
  try {
    const { question } = req.body;

    if (!question) {
      return res.status(400).json({ error: 'Question is required' });
    }

    console.log('Processing query with OpenAI:', question);

    const promptText = await createAnalysisPrompt(question);
    
    const prompt = PromptTemplate.fromTemplate("{prompt}");
    const outputParser = new StringOutputParser();
    
    const chain = prompt.pipe(llm).pipe(outputParser);

    const responseText = await chain.invoke({ prompt: promptText });

    const parsedResponse = parseResponse(responseText);
    
    res.json(parsedResponse);

  } catch (error) {
    console.error('Error processing query:', error);
    
    res.status(500).json({ 
      answer: "I apologize, but I encountered an error processing your query.",
      chart: null,
      confidence: "low",
      error: error.message
    });
  }
});

app.post('/explore-data', async (req, res) => {
  try {
    const { query } = req.body;
    
    if (!dataRetriever) {
      dataRetriever = new AdvancedDataRetriever(excelData, dataSummary, columnStats);
    }

    const optimalData = await dataRetriever.getOptimalData(query || "overview", 30);

    res.json({
      query: query || "overview",
      data_summary: dataRetriever.getDataSummary(),
      column_stats: dataRetriever.getColumnStats(),
      retrieved_data: optimalData,
      retrieval_methods: [
        "Exact match search",
        "OpenAI vector semantic search",
        "Keyword-based fuzzy search",
        "Column-based intelligent search",
        "Numeric range search",
        "Related rows similarity search",
        "Aggregate statistical search",
        "Pattern matching search",
        "Cross-sheet relationship search"
      ],
      total_data_points: {
        sheet1: excelData.sheet1.length,
        sheet2: excelData.sheet2.length,
        sheet3: excelData.sheet3.length
      },
      vector_store_status: vectorStore ? `${vectorStore.vectors.length} OpenAI vectors indexed` : 'Not initialized'
    });

  } catch (error) {
    console.error('Error in data exploration:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/health', (req, res) => {
  const hasApiKey = !!OPENAI_API_KEY && OPENAI_API_KEY !== "your-openai-api-key-here";
  
  res.json({ 
    status: 'Server is running',
    api_provider: 'OpenAI',
    api_key_configured: hasApiKey,
    data_loaded: Object.keys(excelData).length > 0,
    vector_store_initialized: vectorStore !== null,
    vector_count: vectorStore ? vectorStore.vectors.length : 0,
    retrieval_strategies: 9,
    llm_model: "gpt-4o-mini",
    embedding_model: "text-embedding-3-small",
    sheets: {
      sheet1: { count: excelData.sheet1.length },
      sheet2: { count: excelData.sheet2.length },
      sheet3: { count: excelData.sheet3.length }
    },
    endpoints: {
      query: 'POST /query',
      exploreData: 'POST /explore-data',
      health: 'GET /health'
    }
  });
});

async function initializeApp() {
  console.log('Starting application initialization...');
  console.log('🤖 Using OpenAI API');
  
  if (!OPENAI_API_KEY || OPENAI_API_KEY === "your-openai-api-key-here") {
    console.warn('\n⚠️  WARNING: OpenAI API key not configured!');
    console.warn('Set OPENAI_API_KEY environment variable or update the code.');
    console.warn('Example: export OPENAI_API_KEY="sk-your-key-here"\n');
  }
  
  await loadExcelData();
  
  console.log('Initializing OpenAI vector embeddings...');
  try {
    await initializeVectorStore();
  } catch (error) {
    console.error('⚠️  Failed to initialize vector store:', error.message);
    console.log('Continuing without vector search capability...');
  }
  
  dataRetriever = new AdvancedDataRetriever(excelData, dataSummary, columnStats);
  
  app.listen(PORT, () => {
    console.log(`\n🚀 Enhanced server running on http://localhost:${PORT}`);
    console.log(`🔍 Health check: http://localhost:${PORT}/health`);
    
    console.log('\n✅ Advanced multi-strategy data retrieval initialized');
    console.log('🤖 LLM: OpenAI GPT-4o-mini');
    console.log('🧠 Embeddings: OpenAI text-embedding-3-small');
    
    console.log('\n📊 Retrieval Strategies Active (9 total):');
    console.log('   ✓ 1. Exact match search');
    console.log('   ✓ 2. OpenAI vector semantic search (AI embeddings)');
    console.log('   ✓ 3. Keyword-based fuzzy search');
    console.log('   ✓ 4. Column-based intelligent search');
    console.log('   ✓ 5. Numeric range search');
    console.log('   ✓ 6. Related rows similarity matching');
    console.log('   ✓ 7. Aggregate statistical search (sum/avg/max/min)');
    console.log('   ✓ 8. Pattern matching search (email/phone/date/url)');
    console.log('   ✓ 9. Cross-sheet relationship search');
    console.log('   ✓ Combined weighted scoring');
    
    console.log(`\n🧠 Vector Store: ${vectorStore ? vectorStore.vectors.length : 0} OpenAI embeddings indexed`);
    
    console.log('\n📊 Available endpoints:');
    console.log('   POST /query - Analyze with OpenAI-enhanced retrieval');
    console.log('   POST /explore-data - Explore with all strategies');
    console.log('   GET /health - Check server status');
    
    console.log('\n💡 Tips:');
    console.log('   - Set OPENAI_API_KEY environment variable');
    console.log('   - Models used: gpt-4o-mini for chat, text-embedding-3-small for embeddings');
    console.log('   - Change models in the code if needed (e.g., gpt-4, gpt-3.5-turbo)');
  });
}

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

initializeApp().catch(console.error);