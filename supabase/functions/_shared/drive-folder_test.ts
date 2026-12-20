import { assertEquals } from 'jsr:@std/assert@1'
import { driveFolderIdFromInput } from './drive-folder.ts'

Deno.test('folder links and bare IDs', () => {
  assertEquals(driveFolderIdFromInput('https://drive.google.com/drive/folders/1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo'), '1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo')
  assertEquals(driveFolderIdFromInput('https://drive.google.com/drive/u/1/folders/1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo?usp=sharing'), '1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo')
  assertEquals(driveFolderIdFromInput('  1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo '), '1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo')
  assertEquals(driveFolderIdFromInput('https://drive.google.com/open?id=1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo'), '1O2BPqf3Neub2KpgzSrHXsSAG9Q84GwQo')
  assertEquals(driveFolderIdFromInput('Sing Joy'), null)
  assertEquals(driveFolderIdFromInput(''), null)
})
