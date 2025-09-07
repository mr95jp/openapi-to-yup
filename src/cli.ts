#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { OpenAPIToYupConverter, OpenAPIDocument } from './openapi-converter';

function loadJSON(filePath: string): any {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error(`Error loading file ${filePath}:`, error);
    process.exit(1);
  }
}

function processOpenAPIDocument(openApiPath: string): void {
  const outputDir = './schemas';
  const openApiDoc: OpenAPIDocument = loadJSON(openApiPath);
  const converter = new OpenAPIToYupConverter(openApiDoc);
  
  console.log('Processing OpenAPI document...');
  console.log(`Found ${Object.keys(openApiDoc.paths || {}).length} paths\n`);
  
  // Create output directory if it doesn't exist
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  
  if (!openApiDoc.paths) {
    console.log('No paths found in OpenAPI document');
    return;
  }
  
  for (const [pathName, pathMethods] of Object.entries(openApiDoc.paths)) {
    if (!pathMethods || typeof pathMethods !== 'object') continue;
    
    for (const [method, operation] of Object.entries(pathMethods)) {
      if (!operation || typeof operation !== 'object' || !operation.operationId) continue;
      
      const operationId = operation.operationId;
      console.log(`Processing ${operationId} (${method.toUpperCase()} ${pathName})...`);
      
      // Only process if requestBody exists (for form validation)
      let requestBodySchema: any = null;
      
      if (operation.requestBody?.content?.['application/json']?.schema) {
        requestBodySchema = operation.requestBody.content['application/json'].schema;
      } else if (operation.requestBody?.schema) {
        requestBodySchema = operation.requestBody.schema;
      }
      
      // Skip if no requestBody
      if (!requestBodySchema) {
        console.log(`  Skipped (no requestBody)`);
        continue;
      }
      
      // Create output directory for this endpoint
      const endpointOutputDir = path.join(outputDir, operationId);
      if (!fs.existsSync(endpointOutputDir)) {
        fs.mkdirSync(endpointOutputDir, { recursive: true });
      }
      
      // Generate schema
      const schemaFile = path.join(endpointOutputDir, 'schema.ts');
      const code = converter.generateYupCode(requestBodySchema, 'schema');
      fs.writeFileSync(schemaFile, code);
      
      console.log(`  ✓ Generated form validation schema: ${schemaFile}`);
    }
  }
  
  console.log('\n✅ OpenAPI document processed successfully!');
}

// Main execution
if (require.main === module) {
  const args = process.argv.slice(2);
  
  // Show help if no arguments
  if (args.length === 0 || args[0] === '-h' || args[0] === '--help') {
    console.log(`
Usage: yup-schema-generator <openapi-file>

Arguments:
  openapi-file    OpenAPI/Swagger JSON file to process

Output:
  Schemas will be generated in ./schemas directory

Example:
  yup-schema-generator ./swagger.json
    `);
    process.exit(args.length === 0 ? 1 : 0);
  }
  
  // Process the OpenAPI file
  const openApiFile = args[0];
  
  if (!fs.existsSync(openApiFile)) {
    console.error(`Error: File not found: ${openApiFile}`);
    process.exit(1);
  }
  
  processOpenAPIDocument(openApiFile);
}