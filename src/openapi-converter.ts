import * as yup from 'yup';
import { AnyObject, AnySchema, ArraySchema } from 'yup';

export interface OpenAPISchema {
  type?: string;
  format?: string;
  description?: string;
  properties?: Record<string, OpenAPISchema>;
  items?: OpenAPISchema;
  required?: string[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  enum?: any[];
  nullable?: boolean;
  $ref?: string;
  oneOf?: OpenAPISchema[];
  anyOf?: OpenAPISchema[];
  allOf?: OpenAPISchema[];
}

export interface OpenAPIDocument {
  openapi?: string;
  swagger?: string;
  paths?: Record<string, Record<string, any>>;
  components?: {
    schemas?: Record<string, OpenAPISchema>;
    responses?: Record<string, any>;
  };
  definitions?: Record<string, OpenAPISchema>;
}

export interface EndpointSchema {
  endpoint: string;
  method: string;
  operationId: string;
  summary?: string;
  tags?: string[];
  requestSchema?: any;
  responseSchema?: Record<string, any>;
}

export class OpenAPIToYupConverter {
  private definitions: Record<string, OpenAPISchema> = {};
  private schemaCache: Map<string, AnySchema> = new Map();
  private resolving: Set<string> = new Set();

  constructor(private document?: OpenAPIDocument) {
    if (document) {
      this.definitions = document.components?.schemas || document.definitions || {};
    }
  }

  private resolveRef(ref: string): OpenAPISchema | undefined {
    if (!ref.startsWith('#/')) return undefined;
    
    const path = ref.replace('#/', '').split('/');
    let current: any = this.document;
    
    for (const segment of path) {
      current = current?.[segment];
    }
    
    return current as OpenAPISchema;
  }

  private convertStringSchema(schema: OpenAPISchema): yup.StringSchema {
    let yupSchema = yup.string();
    
    if (schema.minLength !== undefined) {
      yupSchema = yupSchema.min(schema.minLength);
    }
    if (schema.maxLength !== undefined) {
      yupSchema = yupSchema.max(schema.maxLength);
    }
    if (schema.pattern) {
      yupSchema = yupSchema.matches(new RegExp(schema.pattern));
    }
    if (schema.format === 'email') {
      yupSchema = yupSchema.email();
    }
    if (schema.format === 'url' || schema.format === 'uri') {
      yupSchema = yupSchema.url();
    }
    if (schema.enum) {
      yupSchema = yupSchema.oneOf(schema.enum);
    }
    
    return yupSchema;
  }

  private convertNumberSchema(schema: OpenAPISchema): yup.NumberSchema {
    let yupSchema = yup.number();
    
    if (schema.type === 'integer') {
      yupSchema = yupSchema.integer();
    }
    if (schema.minimum !== undefined) {
      yupSchema = yupSchema.min(schema.minimum);
    }
    if (schema.maximum !== undefined) {
      yupSchema = yupSchema.max(schema.maximum);
    }
    if (schema.enum) {
      yupSchema = yupSchema.oneOf(schema.enum);
    }
    
    return yupSchema;
  }

  private convertArraySchema(schema: OpenAPISchema): yup.ArraySchema<any, any, any, any> {
    let yupSchema = yup.array();
    
    if (schema.items) {
      const itemSchema = this.convertSchema(schema.items);
      yupSchema = yupSchema.of(itemSchema) as yup.ArraySchema<any, any, any, any>;
    }
    
    if (schema.minLength !== undefined) {
      yupSchema = yupSchema.min(schema.minLength);
    }
    if (schema.maxLength !== undefined) {
      yupSchema = yupSchema.max(schema.maxLength);
    }
    
    return yupSchema as yup.ArraySchema<any, any, any, any>;
  }

  private convertObjectSchema(schema: OpenAPISchema): yup.ObjectSchema<any> {
    const shape: Record<string, AnySchema> = {};
    const requiredFields = schema.required || [];
    
    if (schema.properties) {
      for (const [key, propSchema] of Object.entries(schema.properties)) {
        let fieldSchema = this.convertSchema(propSchema);
        
        if (requiredFields.includes(key)) {
          fieldSchema = fieldSchema.required();
        }
        
        shape[key] = fieldSchema;
      }
    }
    
    return yup.object().shape(shape);
  }

  public convertSchema(schema: OpenAPISchema): AnySchema {
    if (schema.$ref) {
      const refKey = schema.$ref;
      
      // Check if already cached
      if (this.schemaCache.has(refKey)) {
        return this.schemaCache.get(refKey)!;
      }
      
      // Check if we're already resolving this ref (circular reference)
      if (this.resolving.has(refKey)) {
        // Return a mixed schema for circular references
        return yup.mixed();
      }
      
      // Mark as resolving
      this.resolving.add(refKey);
      
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        const converted = this.convertSchema(resolved);
        this.schemaCache.set(refKey, converted);
        this.resolving.delete(refKey);
        return converted;
      }
      
      this.resolving.delete(refKey);
      return yup.mixed();
    }

    if (schema.oneOf && schema.oneOf.length > 0) {
      const schemas = schema.oneOf.map(s => this.convertSchema(s));
      return yup.mixed().test(
        'oneOf',
        'Value must match one of the schemas',
        function(value) {
          return schemas.some(s => s.isValidSync(value));
        }
      );
    }

    if (schema.anyOf && schema.anyOf.length > 0) {
      const schemas = schema.anyOf.map(s => this.convertSchema(s));
      return yup.mixed().test(
        'anyOf',
        'Value must match any of the schemas',
        function(value) {
          return schemas.some(s => s.isValidSync(value));
        }
      );
    }

    if (schema.allOf && schema.allOf.length > 0) {
      const schemas = schema.allOf.map(s => this.convertSchema(s));
      return yup.mixed().test(
        'allOf',
        'Value must match all schemas',
        function(value) {
          return schemas.every(s => s.isValidSync(value));
        }
      );
    }

    let yupSchema: AnySchema;

    switch (schema.type) {
      case 'string':
        yupSchema = this.convertStringSchema(schema);
        break;
      case 'number':
      case 'integer':
        yupSchema = this.convertNumberSchema(schema);
        break;
      case 'boolean':
        yupSchema = yup.boolean();
        break;
      case 'array':
        yupSchema = this.convertArraySchema(schema);
        break;
      case 'object':
        yupSchema = this.convertObjectSchema(schema);
        break;
      default:
        yupSchema = yup.mixed();
    }

    if (schema.nullable) {
      yupSchema = yupSchema.nullable();
    }

    return yupSchema;
  }

  public convertEndpointSchemas(endpoint: EndpointSchema): {
    requestSchema?: AnySchema;
    responseSchemas: Record<string, AnySchema>;
  } {
    const result: {
      requestSchema?: AnySchema;
      responseSchemas: Record<string, AnySchema>;
    } = {
      responseSchemas: {}
    };

    // Convert request schema
    if (endpoint.requestSchema) {
      if (endpoint.requestSchema.$ref || endpoint.requestSchema.type) {
        result.requestSchema = this.convertSchema(endpoint.requestSchema);
      } else if (endpoint.requestSchema.parameters) {
        const shape: Record<string, AnySchema> = {};
        
        for (const [paramName, paramDef] of Object.entries(endpoint.requestSchema.parameters)) {
          const param = paramDef as any;
          if (param.schema) {
            let fieldSchema = this.convertSchema(param.schema);
            if (param.required) {
              fieldSchema = fieldSchema.required();
            }
            shape[paramName] = fieldSchema;
          }
        }
        
        result.requestSchema = yup.object().shape(shape);
      } else if (endpoint.requestSchema.body) {
        result.requestSchema = this.convertSchema(endpoint.requestSchema.body);
      }
    }

    // Convert response schemas
    if (endpoint.responseSchema) {
      for (const [statusCode, response] of Object.entries(endpoint.responseSchema)) {
        if (response.schema) {
          result.responseSchemas[statusCode] = this.convertSchema(response.schema);
        } else if (response.$ref) {
          result.responseSchemas[statusCode] = this.convertSchema({ $ref: response.$ref });
        }
      }
    }

    return result;
  }

  public generateYupCode(schema: OpenAPISchema, schemaName: string = 'schema'): string {
    const lines: string[] = [];
    const nestedSchemas = new Map<string, string>();
    
    lines.push("import * as yup from 'yup';");
    lines.push("");
    
    // If it's just a $ref, resolve it first
    let resolvedSchema = schema;
    if (schema.$ref && !schema.type && !schema.properties) {
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        resolvedSchema = resolved;
      }
    }
    
    const schemaCode = this.generateSchemaCodeWithNested(resolvedSchema, schemaName, nestedSchemas);
    
    // Add nested schemas first
    for (const [nestedName, nestedCode] of nestedSchemas) {
      lines.push(nestedCode);
      lines.push("");
    }
    
    lines.push(schemaCode);
    lines.push("");
    lines.push(`export default ${schemaName};`);
    
    return lines.join("\n");
  }

  private generateSchemaCodeWithNested(schema: OpenAPISchema, varName: string, nestedSchemas: Map<string, string>): string {
    if (schema.$ref) {
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        return this.generateSchemaCodeWithNested(resolved, varName, nestedSchemas);
      }
      return `const ${varName} = yup.mixed(); // Unresolved reference: ${schema.$ref}`;
    }

    switch (schema.type) {
      case 'object':
        return this.generateObjectSchemaCodeWithNested(schema, varName, nestedSchemas);
      default:
        return this.generateSchemaCode(schema, varName);
    }
  }

  private generateObjectSchemaCodeWithNested(schema: OpenAPISchema, varName: string, nestedSchemas: Map<string, string>): string {
    const lines: string[] = [];
    const requiredFields = schema.required || [];
    
    lines.push(`const ${varName} = yup.object().shape({`);
    
    if (schema.properties) {
      for (const [key, propSchema] of Object.entries(schema.properties)) {
        let fieldCode = this.generateInlineSchemaCodeWithNested(propSchema, key, nestedSchemas);
        
        if (requiredFields.includes(key)) {
          fieldCode += `.required()`;
        }
        
        // Format description as single line comment
        const description = propSchema.description;
        const comment = description ? ` // ${description.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim()}` : '';
        
        lines.push(`  ${key}: ${fieldCode},${comment}`);
      }
    }
    
    lines.push('});');
    
    return lines.join('\n');
  }

  private generateInlineSchemaCodeWithNested(schema: OpenAPISchema, fieldName: string, nestedSchemas: Map<string, string>): string {
    if (schema.$ref) {
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        return this.generateInlineSchemaCodeWithNested(resolved, fieldName, nestedSchemas);
      }
      return `yup.mixed() /* ${schema.$ref} */`;
    }

    switch (schema.type) {
      case 'object':
        if (!schema.properties) {
          return 'yup.object()';
        }
        
        // Create a nested schema variable
        const nestedSchemaName = `${fieldName}Schema`;
        const nestedCode = this.generateObjectSchemaCodeWithNested(schema, nestedSchemaName, nestedSchemas);
        nestedSchemas.set(nestedSchemaName, nestedCode);
        
        return nestedSchemaName;
        
      case 'array':
        let arrayCode = 'yup.array()';
        if (schema.items) {
          const itemCode = this.generateInlineSchemaCodeWithNested(schema.items, `${fieldName}Item`, nestedSchemas);
          arrayCode += `.of(${itemCode})`;
        }
        return arrayCode;
        
      case 'string':
        let stringCode = 'yup.string()';
        if (schema.minLength) stringCode += `.min(${schema.minLength})`;
        if (schema.maxLength) stringCode += `.max(${schema.maxLength})`;
        if (schema.pattern) stringCode += `.matches(/${schema.pattern}/)`;
        if (schema.format === 'email') stringCode += '.email()';
        if (schema.format === 'url') stringCode += '.url()';
        if (schema.enum) {
          const enumValues = schema.enum.map(e => JSON.stringify(e)).join(', ');
          stringCode += `.oneOf([${enumValues}])`;
        }
        return stringCode;
        
      default:
        return this.generateInlineSchemaCode(schema);
    }
  }

  private generateSchemaCode(schema: OpenAPISchema, varName: string): string {
    if (schema.$ref) {
      // Try to resolve the reference
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        return this.generateSchemaCode(resolved, varName);
      }
      return `const ${varName} = yup.mixed(); // Unresolved reference: ${schema.$ref}`;
    }

    switch (schema.type) {
      case 'string':
        return this.generateStringSchemaCode(schema, varName);
      case 'number':
      case 'integer':
        return this.generateNumberSchemaCode(schema, varName);
      case 'boolean':
        return `const ${varName} = yup.boolean();`;
      case 'array':
        return this.generateArraySchemaCode(schema, varName);
      case 'object':
        return this.generateObjectSchemaCode(schema, varName);
      default:
        return `const ${varName} = yup.mixed();`;
    }
  }

  private generateStringSchemaCode(schema: OpenAPISchema, varName: string): string {
    let code = `const ${varName} = yup.string()`;
    
    if (schema.minLength !== undefined) {
      code += `.min(${schema.minLength})`;
    }
    if (schema.maxLength !== undefined) {
      code += `.max(${schema.maxLength})`;
    }
    if (schema.pattern) {
      code += `.matches(/${schema.pattern}/)`;
    }
    if (schema.format === 'email') {
      code += `.email()`;
    }
    if (schema.format === 'url' || schema.format === 'uri') {
      code += `.url()`;
    }
    if (schema.enum) {
      code += `.oneOf([${schema.enum.map(e => JSON.stringify(e)).join(', ')}])`;
    }
    
    return code + ';';
  }

  private generateNumberSchemaCode(schema: OpenAPISchema, varName: string): string {
    let code = `const ${varName} = yup.number()`;
    
    if (schema.type === 'integer') {
      code += `.integer()`;
    }
    if (schema.minimum !== undefined) {
      code += `.min(${schema.minimum})`;
    }
    if (schema.maximum !== undefined) {
      code += `.max(${schema.maximum})`;
    }
    if (schema.enum) {
      code += `.oneOf([${schema.enum.join(', ')}])`;
    }
    
    return code + ';';
  }

  private generateArraySchemaCode(schema: OpenAPISchema, varName: string): string {
    let code = `const ${varName} = yup.array()`;
    
    if (schema.items) {
      const itemSchemaCode = this.generateInlineSchemaCode(schema.items);
      code += `.of(${itemSchemaCode})`;
    }
    
    if (schema.minLength !== undefined) {
      code += `.min(${schema.minLength})`;
    }
    if (schema.maxLength !== undefined) {
      code += `.max(${schema.maxLength})`;
    }
    
    return code + ';';
  }

  private generateObjectSchemaCode(schema: OpenAPISchema, varName: string): string {
    const lines: string[] = [];
    const requiredFields = schema.required || [];
    
    lines.push(`const ${varName} = yup.object().shape({`);
    
    if (schema.properties) {
      for (const [key, propSchema] of Object.entries(schema.properties)) {
        let fieldCode = this.generateInlineSchemaCode(propSchema);
        
        if (requiredFields.includes(key)) {
          fieldCode += `.required()`;
        }
        
        // Format description as single line comment
        const description = propSchema.description;
        const comment = description ? ` // ${description.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim()}` : '';
        
        lines.push(`  ${key}: ${fieldCode},${comment}`);
      }
    }
    
    lines.push('});');
    
    return lines.join('\n');
  }

  private generateInlineSchemaCode(schema: OpenAPISchema): string {
    if (schema.$ref) {
      // Try to resolve the reference
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        return this.generateInlineSchemaCode(resolved);
      }
      return `yup.mixed() /* ${schema.$ref} */`;
    }

    switch (schema.type) {
      case 'string':
        let stringCode = 'yup.string()';
        if (schema.minLength) stringCode += `.min(${schema.minLength})`;
        if (schema.maxLength) stringCode += `.max(${schema.maxLength})`;
        if (schema.pattern) stringCode += `.matches(/${schema.pattern}/)`;
        if (schema.format === 'email') stringCode += '.email()';
        if (schema.format === 'url') stringCode += '.url()';
        if (schema.enum) {
          const enumValues = schema.enum.map(e => JSON.stringify(e)).join(', ');
          stringCode += `.oneOf([${enumValues}])`;
        }
        return stringCode;
      
      case 'number':
      case 'integer':
        let numberCode = 'yup.number()';
        if (schema.type === 'integer') numberCode += '.integer()';
        if (schema.minimum !== undefined) numberCode += `.min(${schema.minimum})`;
        if (schema.maximum !== undefined) numberCode += `.max(${schema.maximum})`;
        return numberCode;
      
      case 'boolean':
        return 'yup.boolean()';
      
      case 'array':
        let arrayCode = 'yup.array()';
        if (schema.items) {
          arrayCode += `.of(${this.generateInlineSchemaCode(schema.items)})`;
        }
        return arrayCode;
      
      case 'object':
        if (!schema.properties) {
          return 'yup.object()';
        }
        const shape: string[] = [];
        const requiredFields = schema.required || [];
        for (const [key, propSchema] of Object.entries(schema.properties)) {
          let fieldCode = this.generateInlineSchemaCode(propSchema);
          if (requiredFields.includes(key)) {
            fieldCode += '.required()';
          }
          shape.push(`${key}: ${fieldCode}`);
        }
        
        // Format inline objects better for readability
        if (shape.length > 3) {
          return `yup.object().shape({\n    ${shape.join(',\n    ')}\n  })`;
        }
        return `yup.object().shape({ ${shape.join(', ')} })`;
      
      default:
        return 'yup.mixed()';
    }
  }
}

export default OpenAPIToYupConverter;