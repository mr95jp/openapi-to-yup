import { OpenAPIToYupConverter } from '../openapi-converter';
import type { OpenAPIDocument, OpenAPISchema } from '../openapi-converter';

describe('OpenAPIToYupConverter', () => {
  let converter: OpenAPIToYupConverter;
  let mockDocument: OpenAPIDocument;

  beforeEach(() => {
    mockDocument = {
      openapi: '3.0.0',
      components: {
        schemas: {
          UserSchema: {
            type: 'object',
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 30, description: 'ユーザー名' },
              email: { type: 'string', format: 'email', description: 'メールアドレス' },
              age: { type: 'integer', minimum: 0, maximum: 120 }
            },
            required: ['name', 'email']
          }
        }
      }
    };
    converter = new OpenAPIToYupConverter(mockDocument);
  });

  describe('基本的なスキーマ変換', () => {
    it('string型を正しく変換する', () => {
      const schema: OpenAPISchema = {
        type: 'string',
        minLength: 1,
        maxLength: 10
      };
      
      const yupSchema = converter.convertSchema(schema);
      expect(() => yupSchema.validateSync('test')).not.toThrow();
      expect(() => yupSchema.validateSync('')).toThrow(); // Empty string should fail minLength
    });

    it('number型を正しく変換する', () => {
      const schema: OpenAPISchema = {
        type: 'integer',
        minimum: 0,
        maximum: 100
      };
      
      const yupSchema = converter.convertSchema(schema);
      expect(() => yupSchema.validateSync(50)).not.toThrow();
      expect(() => yupSchema.validateSync(-1)).toThrow();
    });

    it('enum値をoneOf()に変換する', () => {
      const schema: OpenAPISchema = {
        type: 'string',
        enum: ['admin', 'user', 'guest']
      };
      
      const yupSchema = converter.convertSchema(schema);
      expect(() => yupSchema.validateSync('admin')).not.toThrow();
      expect(() => yupSchema.validateSync('invalid')).toThrow();
    });
  });

  describe('$ref参照解決', () => {
    it('$ref参照を正しく解決する', () => {
      const schema: OpenAPISchema = {
        $ref: '#/components/schemas/UserSchema'
      };
      
      const yupSchema = converter.convertSchema(schema);
      expect(() => yupSchema.validateSync({
        name: 'John',
        email: 'john@example.com',
        age: 25
      })).not.toThrow();
    });
  });

  describe('Yupコード生成', () => {
    it('適切なTypeScriptコードを生成する', () => {
      const schema: OpenAPISchema = {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'ユーザー名' },
          email: { type: 'string', format: 'email' }
        },
        required: ['name']
      };
      
      const code = converter.generateYupCode(schema, 'testSchema');
      
      expect(code).toContain('import * as yup from \'yup\'');
      expect(code).toContain('export default testSchema');
      expect(code).toContain('// ユーザー名');
      expect(code).toContain('.email()');
      expect(code).toContain('.required()');
    });
  });
});