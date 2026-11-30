const path = require('node:path')
const dotenv = require('dotenv')

const root = path.join(__dirname, '..', '..')
dotenv.config({ path: [path.join(root, '.env'), path.join(root, '.env.local')] })
