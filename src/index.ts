import * as yup from 'yup';

export interface FieldOptions {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  email?: boolean;
  url?: boolean;
  integer?: boolean;
  positive?: boolean;
  properties?: Record<string, FieldOptions>;
  items?: FieldOptions;
}

export interface GeneratorConfig {
  strict?: boolean;
  noUnknown?: boolean;
  fieldOptions?: Record<string, FieldOptions>;
}

export type YupSchemaType = 
  | yup.StringSchema
  | yup.NumberSchema
  | yup.BooleanSchema
  | yup.DateSchema
  | yup.ArraySchema<any, any>
  | yup.ObjectSchema<any>
  | yup.MixedSchema;

/**
 * オブジェクトからYupバリデーションスキーマを自動生成するクラス
 */
export class YupSchemaGenerator {
  private readonly typeMap = {
    string: 'string',
    number: 'number',
    boolean: 'boolean',
    date: 'date',
    array: 'array',
    object: 'object'
  } as const;

  /**
   * オブジェクトの型を判定
   */
  private getType(value: any): keyof typeof this.typeMap {
    if (value === null || value === undefined) {
      return 'string'; // デフォルト
    }
    
    if (Array.isArray(value)) {
      return 'array';
    }
    
    if (value instanceof Date) {
      return 'date';
    }
    
    if (typeof value === 'object') {
      return 'object';
    }
    
    return typeof value as keyof typeof this.typeMap;
  }

  /**
   * 配列の要素型を推定
   */
  private inferArrayItemType(array: any[]): keyof typeof this.typeMap {
    if (array.length === 0) {
      return 'string'; // デフォルト
    }
    
    const firstItem = array[0];
    return this.getType(firstItem);
  }

  /**
   * 単一の値からYupスキーマを生成
   */
  public createSchemaForValue(value: any, options: FieldOptions = {}): YupSchemaType {
    const type = this.getType(value);
    
    switch (type) {
      case 'string':
        let stringSchema = yup.string();
        if (options.required) stringSchema = stringSchema.required();
        if (options.minLength) stringSchema = stringSchema.min(options.minLength);
        if (options.maxLength) stringSchema = stringSchema.max(options.maxLength);
        if (options.email) stringSchema = stringSchema.email();
        if (options.url) stringSchema = stringSchema.url();
        return stringSchema;
        
      case 'number':
        let numberSchema = yup.number();
        if (options.required) numberSchema = numberSchema.required();
        if (options.min !== undefined) numberSchema = numberSchema.min(options.min);
        if (options.max !== undefined) numberSchema = numberSchema.max(options.max);
        if (options.integer) numberSchema = numberSchema.integer();
        if (options.positive) numberSchema = numberSchema.positive();
        return numberSchema;
        
      case 'boolean':
        let booleanSchema = yup.boolean();
        if (options.required) booleanSchema = booleanSchema.required();
        return booleanSchema;
        
      case 'date':
        let dateSchema = yup.date();
        if (options.required) dateSchema = dateSchema.required();
        if (options.min) dateSchema = dateSchema.min(options.min);
        if (options.max) dateSchema = dateSchema.max(options.max);
        return dateSchema;
        
      case 'array':
        let arraySchema = yup.array();
        if (options.required) arraySchema = arraySchema.required();
        if (options.minLength) arraySchema = arraySchema.min(options.minLength);
        if (options.maxLength) arraySchema = arraySchema.max(options.maxLength);
        
        // 配列の要素型を推定
        if (Array.isArray(value) && value.length > 0) {
          const itemSchema = this.createSchemaForValue(value[0], options.items || {});
          arraySchema = arraySchema.of(itemSchema) as any;
        }
        return arraySchema;
        
      case 'object':
        if (value === null) {
          return yup.mixed().nullable() as any;
        }
        return this.generateFromObject(value, options.properties || {});
        
      default:
        return yup.mixed();
    }
  }

  /**
   * オブジェクトからYupスキーマを生成（メイン関数）
   */
  public generateFromObject(obj: Record<string, any>, fieldOptions: Record<string, FieldOptions> = {}): yup.ObjectSchema<any> {
    const shape: Record<string, YupSchemaType> = {};
    
    for (const [key, value] of Object.entries(obj)) {
      const options = fieldOptions[key] || {};
      shape[key] = this.createSchemaForValue(value, options);
    }
    
    return yup.object().shape(shape);
  }

  /**
   * 設定付きでスキーマを生成
   */
  public generateWithConfig(obj: Record<string, any>, config: GeneratorConfig = {}): yup.ObjectSchema<any> {
    const {
      strict = false,
      noUnknown = false,
      fieldOptions = {}
    } = config;
    
    let schema = this.generateFromObject(obj, fieldOptions);
    
    if (strict) {
      schema = schema.strict();
    }
    
    if (noUnknown) {
      schema = schema.noUnknown();
    }
    
    return schema;
  }

  /**
   * スキーマのJavaScriptコードを文字列として生成
   */
  public generateSchemaCode(obj: Record<string, any>, config: GeneratorConfig = {}): string {
    const nestedSchemas = new Map<string, string[]>();
    const lines: string[] = [];
    
    lines.push("import * as yup from 'yup';");
    lines.push("");
    
    // ネストしたオブジェクトのスキーマを最初に生成
    const schemaLines = this.generateSchemaLinesWithNested(obj, config.fieldOptions || {}, nestedSchemas);
    
    // ネストしたスキーマを先に定義
    if (nestedSchemas.size > 0) {
      for (const [schemaName, schemaContent] of nestedSchemas) {
        lines.push(`const ${schemaName} = yup.object().shape({`);
        for (const line of schemaContent) {
          lines.push(`  ${line},`);
        }
        lines.push("});");
        lines.push("");
      }
    }
    
    // メインスキーマを生成
    lines.push("const schema = yup.object().shape({");
    for (const line of schemaLines) {
      lines.push(`  ${line},`);
    }
    lines.push("});");
    
    if (config.strict) {
      lines.push("");
      lines.push("schema.strict();");
    }
    
    if (config.noUnknown) {
      lines.push("");
      lines.push("schema.noUnknown();");
    }
    
    lines.push("");
    lines.push("export default schema;");
    
    return lines.join("\n");
  }

  /**
   * ネストしたオブジェクト用にスキーマ行を生成
   */
  private generateSchemaLinesWithNested(
    obj: Record<string, any>, 
    fieldOptions: Record<string, FieldOptions> = {}, 
    nestedSchemas: Map<string, string[]>, 
    depth: number = 0
  ): string[] {
    const lines: string[] = [];
    
    for (const [key, value] of Object.entries(obj)) {
      const options = fieldOptions[key] || {};
      const type = this.getType(value);
      
      if (type === 'object' && value !== null) {
        // ネストしたオブジェクトの場合
        const schemaName = this.generateSchemaName(key, depth);
        const nestedLines = this.generateSchemaLinesWithNested(value, options.properties || {}, nestedSchemas, depth + 1);
        nestedSchemas.set(schemaName, nestedLines);
        
        let schemaRef = schemaName;
        if (options.required) {
          schemaRef += '.required()';
        }
        lines.push(`${key}: ${schemaRef}`);
      } else {
        const schemaLine = this.generateSchemaLineCode(key, value, options);
        lines.push(schemaLine);
      }
    }
    
    return lines;
  }

  /**
   * スキーマ名を生成
   */
  private generateSchemaName(key: string, depth: number = 0): string {
    const pascalCase = key.charAt(0).toUpperCase() + key.slice(1);
    return `${pascalCase.replace(/[^a-zA-Z0-9]/g, '')}Schema`;
  }

  /**
   * 単一フィールドのスキーマコードを生成
   */
  private generateSchemaLineCode(key: string, value: any, options: FieldOptions = {}): string {
    const type = this.getType(value);
    let schemaCode = '';
    
    switch (type) {
      case 'string':
        schemaCode = 'yup.string()';
        if (options.required) schemaCode += '.required()';
        if (options.minLength) schemaCode += `.min(${options.minLength})`;
        if (options.maxLength) schemaCode += `.max(${options.maxLength})`;
        if (options.email) schemaCode += '.email()';
        if (options.url) schemaCode += '.url()';
        break;
        
      case 'number':
        schemaCode = 'yup.number()';
        if (options.required) schemaCode += '.required()';
        if (options.min !== undefined) schemaCode += `.min(${options.min})`;
        if (options.max !== undefined) schemaCode += `.max(${options.max})`;
        if (options.integer) schemaCode += '.integer()';
        if (options.positive) schemaCode += '.positive()';
        break;
        
      case 'boolean':
        schemaCode = 'yup.boolean()';
        if (options.required) schemaCode += '.required()';
        break;
        
      case 'date':
        schemaCode = 'yup.date()';
        if (options.required) schemaCode += '.required()';
        break;
        
      case 'array':
        schemaCode = 'yup.array()';
        if (options.required) schemaCode += '.required()';
        if (options.minLength) schemaCode += `.min(${options.minLength})`;
        if (options.maxLength) schemaCode += `.max(${options.maxLength})`;
        
        if (Array.isArray(value) && value.length > 0) {
          const itemType = this.inferArrayItemType(value);
          schemaCode += `.of(yup.${itemType}())`;
        }
        break;
        
      case 'object':
        if (value === null) {
          schemaCode = 'yup.mixed().nullable()';
        } else {
          // ネストしたオブジェクトの場合は参照名を使用
          const schemaName = this.generateSchemaName(key);
          schemaCode = schemaName;
        }
        break;
        
      default:
        schemaCode = 'yup.mixed()';
    }
    
    return `${key}: ${schemaCode}`;
  }
}

// デフォルトエクスポート
export default YupSchemaGenerator;

// 便利な関数をエクスポート
export const createYupSchema = (obj: Record<string, any>, config?: GeneratorConfig) => {
  const generator = new YupSchemaGenerator();
  return generator.generateWithConfig(obj, config);
};

export const generateSchemaCode = (obj: Record<string, any>, config?: GeneratorConfig) => {
  const generator = new YupSchemaGenerator();
  return generator.generateSchemaCode(obj, config);
};

// OpenAPI converter exports
export { OpenAPIToYupConverter } from './openapi-converter';
export type { OpenAPISchema, OpenAPIDocument, EndpointSchema } from './openapi-converter';