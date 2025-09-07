# Yup Schema Generator

**Automatically generate Yup validation schemas from OpenAPI/Swagger specifications**

Generate Yup schemas directly from OpenAPI documents for form validation and output as TypeScript code.

## Features

- 🚀 **Direct OpenAPI/Swagger JSON processing**
- 📝 **Japanese comment support** - Automatically adds description fields as comments
- 🔗 **`$ref` reference resolution** - Automatically resolves component definitions
- 🎯 **requestBody extraction only** - Optimized for form validation purposes
- 🏗️ **Nested object separation** - Makes complex structures readable
- ✅ **Automatic enum value support** - Auto-converts to `oneOf()`
- 📦 **TypeScript support** - Complete type safety

## Setup

```bash
# Install dependencies
npm install

# Build
npm run build
```

## Usage

```bash
# Development
npm run generate:dev -- ./swagger.json

# After build
npm run generate -- ./swagger.json
```

**Note**: 
- Input file is expected to be `./swagger.json`
- Output directory is fixed to `./schemas`

### Output Example

#### Input (OpenAPI Specification)
```json
{
  "paths": {
    "/users": {
      "post": {
        "operationId": "user.create",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "properties": {
                  "name": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 30,
                    "description": "User name"
                  },
                  "email": {
                    "type": "string",
                    "format": "email",
                    "description": "Email address"
                  },
                  "role": {
                    "type": "string",
                    "enum": ["admin", "user"],
                    "description": "User role"
                  }
                },
                "required": ["name", "email"]
              }
            }
          }
        }
      }
    }
  }
}
```

#### Output (Generated Schema)
```typescript
import * as yup from 'yup';

const schema = yup.object().shape({
  name: yup.string().min(1).max(30).required(), // User name
  email: yup.string().email().required(), // Email address
  role: yup.string().oneOf(["admin", "user"]), // User role
});

export default schema;
```

## Advanced Examples

### Complex Nested Objects

```typescript
// Nested objects are automatically separated
const officesItemSchema = yup.object().shape({
  id: yup.number().integer().required(), // Property ID
  name: yup.string().min(1).required(), // Property name
  is_private: yup.boolean(), // Private flag
});

const schema = yup.object().shape({
  offices: yup.array().of(officesItemSchema).required(), // Property array
  total_count: yup.number().integer(), // Total count
});
```

### Usage with React Hook Form

```typescript
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import schema from './schemas/user.create/schema';

const UserForm = () => {
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: yupResolver(schema)
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <input {...register('name')} />
      {errors.name && <span>{errors.name.message}</span>}
      
      <input {...register('email')} />
      {errors.email && <span>{errors.email.message}</span>}
      
      <button type="submit">Submit</button>
    </form>
  );
};
```

## Project Structure

```
.
├── src/
│   ├── index.ts              # Main library
│   ├── openapi-converter.ts  # OpenAPI to Yup conversion logic
│   ├── cli.ts               # CLI interface
│   └── test/
│       └── index.test.ts    # Test files
├── lib/                    # Built files
├── schemas/                # Generated schemas
├── yup.md                  # Yup function reference
├── package.json
├── tsconfig.json
└── README.md
```

## Development Commands

```bash
# Build
npm run build

# Run tests
npm test
```

## Supported

### OpenAPI Specifications
- ✅ OpenAPI 3.0+
- ✅ Swagger 2.0

### Yup Schemas
- ✅ `string()`, `number()`, `boolean()`, `array()`, `object()`
- ✅ Validations: `required()`, `min()`, `max()`, `email()`, `oneOf()`
- ✅ Nested objects
- ✅ Array element type specification
- ✅ Automatic `oneOf()` conversion for enum values

### Output Format
- ✅ TypeScript (.ts)

## FAQ

### Q: Which endpoints are processed?
A: Only endpoints with `requestBody` are processed. This tool is specialized for form validation purposes.

### Q: Are Japanese descriptions supported?
A: Yes. OpenAPI description fields are output as comments as-is.

### Q: Are deeply nested objects supported?
A: Yes. They are automatically separated into separate variables for readability.

### Q: How are enum values processed?
A: They are automatically converted to `oneOf([value1, value2, ...])`.

## License

MIT License