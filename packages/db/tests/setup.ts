import { afterAll } from 'vitest'
import { admin } from './helpers'

// Cada archivo de pruebas deja la base local como la encontró.
afterAll(async () => {
  await admin.from('brands').delete().like('name', 'Prueba %')
  await admin.from('allowed_emails').delete().like('email', 'test-%@example.com')
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  for (const user of data.users) {
    if (user.email?.startsWith('test-') && user.email.endsWith('@example.com')) await admin.auth.admin.deleteUser(user.id)
  }
})
